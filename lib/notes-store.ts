import 'server-only';
import type { createAdminClient } from '@/lib/supabase/server';
import { getChatHistory, getFanNotes, markChatUnread, type OmFanNote } from '@/lib/om';
import { computeChatState } from '@/lib/welcome';
import { checkNotes, mergeTargets, parseNotesTemplate, type NotesField } from '@/lib/targets';
import { aiFieldList, chatTranscript, noteText, normalizeFields } from '@/lib/fan-notes';
import { summarizeChat, AI_MODEL, AiNotConfigured } from '@/lib/ai-notes';
import { loadSetting, saveChatState, syncRecentSales } from '@/lib/sync';

type Db = ReturnType<typeof createAdminClient>;

/** OM-Notizen eines Fans in bt_fan_notes kopieren (gleiche Notiz = gleiche Zeile, Änderungen werden übernommen). */
export async function saveOmNotes(db: Db, accountId: number, fanId: string, notes: OmFanNote[]) {
  if (!notes.length) return 0;
  const now = new Date().toISOString();
  const { error } = await db.from('bt_fan_notes').upsert(notes.map(n => ({
    om_account_id: accountId, fan_id: fanId, source: 'om', om_note_id: String(n.id),
    title: n.title, note: n.note ?? '', pinned: !!n.pinned,
    created_at: n.created_at ?? now, updated_at: n.updated_at ?? n.created_at ?? now, collected_at: now,
  })), { onConflict: 'om_account_id,om_note_id' });
  if (error) throw new Error(`Notizen speichern: ${error.message}`);
  return notes.length;
}

/**
 * Sammelt die OM-Notizen der Fans ein, die in den letzten 14 Tagen geschrieben haben, je Fan höchstens einmal am Tag.
 * Der Notizen-Endpunkt liest nur OnlyMonsters (kein OnlyFans-Aufruf), ändert also keinen Gelesen-Status.
 */
export async function collectOmNotes(db: Db, deadline: number) {
  const since = new Date(Date.now() - 14 * 86400_000).toISOString();
  const stale = new Date(Date.now() - 20 * 3600_000).toISOString();
  const { data, error } = await db.from('bt_chat_state').select('om_account_id, fan_id, notes_collected_at')
    .gte('last_fan_msg_at', since).or(`notes_collected_at.is.null,notes_collected_at.lt.${stale}`)
    .order('last_fan_msg_at', { ascending: false }).limit(400);
  if (error) return { checked: 0, saved: 0, open: 0, errors: [`Notizen sammeln: ${error.message}`] };
  const todo = data ?? [];
  const byAccount = new Map<number, typeof todo>();
  for (const r of todo) byAccount.set(r.om_account_id, [...(byAccount.get(r.om_account_id) ?? []), r]);
  let checked = 0, saved = 0;
  const errors: string[] = [];
  await Promise.all([...byAccount.entries()].map(async ([accountId, list]) => {
    for (const r of list) {
      if (Date.now() > deadline || errors.length > 20) return;
      try {
        await new Promise(res => setTimeout(res, 350));
        saved += await saveOmNotes(db, accountId, r.fan_id, await getFanNotes(accountId, r.fan_id, 50));
        await db.from('bt_chat_state').update({ notes_collected_at: new Date().toISOString() })
          .eq('om_account_id', accountId).eq('fan_id', r.fan_id);
        checked++;
      } catch (e) {
        errors.push(`Notizen ${accountId}/${r.fan_id}: ${(e as Error).message}`);
      }
    }
  }));
  return { checked, saved, open: todo.length - checked, errors };
}

type FanKey = { om_account_id: number; fan_id: string };

/** Ergebnis der Vorlagen-Prüfung speichern (bt_fan_notes_check). Ohne fields wird die Vorlage aus Settings geladen. */
export async function saveNotesCheck(db: Db, accountId: number, fanId: string, notes: OmFanNote[], fields?: NotesField[]) {
  const r = checkNotes(notes, fields ?? parseNotesTemplate(await loadSetting(db, 'notes_template')));
  const now = new Date().toISOString();
  const { error } = await db.from('bt_fan_notes_check').upsert({
    om_account_id: accountId, fan_id: fanId, filled: r.filled, missing: r.missing, note_count: notes.length, checked_at: now,
  }, { onConflict: 'om_account_id,fan_id' });
  if (error) throw new Error(`Notes-Prüfung speichern: ${error.message}`);
  await db.from('bt_chat_state').update({ notes_collected_at: now }).eq('om_account_id', accountId).eq('fan_id', fanId);
  return r;
}

/**
 * Holt für die gegebenen Fans die OM-Notizen, speichert sie und prüft sie gegen die Notiz-Vorlage (bt_fan_notes_check).
 * Nur OnlyMonsters-Lesezugriff auf Notizen: ändert keinen Gelesen-Status in OnlyFans.
 */
export async function refreshNotesChecks(db: Db, fans: FanKey[], deadline: number) {
  const fields = parseNotesTemplate(await loadSetting(db, 'notes_template'));
  const byAccount = new Map<number, string[]>();
  for (const f of fans) byAccount.set(f.om_account_id, [...(byAccount.get(f.om_account_id) ?? []), f.fan_id]);
  let checked = 0;
  const errors: string[] = [];
  await Promise.all([...byAccount.entries()].map(async ([accountId, ids]) => {
    for (const fanId of [...new Set(ids)]) {
      if (Date.now() > deadline || errors.length > 20) return;
      try {
        const notes = await getFanNotes(accountId, fanId, 50);
        await saveOmNotes(db, accountId, fanId, notes);
        await saveNotesCheck(db, accountId, fanId, notes, fields);
        checked++;
        await new Promise(res => setTimeout(res, 300));
      } catch (e) {
        errors.push(`Notes ${accountId}/${fanId}: ${(e as Error).message}`);
      }
    }
  }));
  return { checked, errors };
}

/** Prüfung gilt als frisch, wenn sie jünger als maxAgeMin ist und nach dem letzten Kauf lief. */
export function needsNotesCheck(checkedAt: string | null | undefined, lastBuyAt: string | null | undefined, now: number, maxAgeMin: number) {
  if (!checkedAt) return true;
  const c = Date.parse(checkedAt);
  if (!Number.isFinite(c) || now - c > maxAgeMin * 60_000) return true;
  return !!lastBuyAt && Date.parse(lastBuyAt) > c;
}

/**
 * Sync: Notizen aller Fans prüfen, die in den letzten 3 Tagen gekauft haben und insgesamt mindestens notes_min_spend
 * ausgegeben haben (Tan 16.12.: ab $20 müssen Notizen da sein). Höchstens alle 2 Stunden je Fan.
 */
export async function checkSpenderNotes(db: Db, deadline: number) {
  const targets = mergeTargets(await loadSetting(db, 'targets'));
  const since = new Date(Date.now() - 3 * 86400_000).toISOString();
  const { data: tx, error } = await db.from('bt_transactions').select('om_account_id, fan_id, occurred_at')
    .gte('occurred_at', since).not('fan_id', 'is', null).order('occurred_at', { ascending: false }).limit(5000);
  if (error) return { checked: 0, open: 0, errors: [`Käufe lesen: ${error.message}`] };
  const lastBuy = new Map<string, FanKey & { at: string }>();
  for (const t of tx ?? []) {
    const k = `${t.om_account_id}:${t.fan_id}`;
    if (!lastBuy.has(k)) lastBuy.set(k, { om_account_id: t.om_account_id, fan_id: String(t.fan_id), at: t.occurred_at });
  }
  const cands = [...lastBuy.values()];
  const spent = new Map<string, number>();
  const checks = new Map<string, string>();
  const accounts = [...new Set(cands.map(c => c.om_account_id))];
  await Promise.all(accounts.map(async acc => {
    const ids = cands.filter(c => c.om_account_id === acc).map(c => c.fan_id);
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const [s, c] = await Promise.all([
        db.from('bt_fan_summary').select('fan_id, spent').eq('om_account_id', acc).in('fan_id', chunk),
        db.from('bt_fan_notes_check').select('fan_id, checked_at').eq('om_account_id', acc).in('fan_id', chunk),
      ]);
      for (const r of s.data ?? []) spent.set(`${acc}:${r.fan_id}`, Number(r.spent) || 0);
      for (const r of c.data ?? []) checks.set(`${acc}:${r.fan_id}`, r.checked_at);
    }
  }));
  const now = Date.now();
  const todo = cands
    .filter(c => (spent.get(`${c.om_account_id}:${c.fan_id}`) ?? 0) >= Math.max(targets.notes_min_spend, 0.01))
    .filter(c => needsNotesCheck(checks.get(`${c.om_account_id}:${c.fan_id}`), c.at, now, 120))
    .sort((a, b) => (spent.get(`${b.om_account_id}:${b.fan_id}`) ?? 0) - (spent.get(`${a.om_account_id}:${a.fan_id}`) ?? 0));
  const r = await refreshNotesChecks(db, todo, deadline);
  return { checked: r.checked, open: todo.length - r.checked, errors: r.errors };
}

/** Top Spenders im Hintergrund: Käufe der letzten Stunden nachladen, dann Notizen der gezeigten Spender prüfen. */
export async function refreshSpenders(db: Db, sales: boolean, fans: FanKey[], budgetMs = 75_000) {
  const deadline = Date.now() + budgetMs;
  if (sales) await syncRecentSales(db).catch(() => undefined);
  if (fans.length) await refreshNotesChecks(db, fans, deadline).catch(() => undefined);
}

const displayFan = (f: { username?: string | null; custom_name?: string | null } | null, id: string) =>
  f?.custom_name || (f?.username ? `@${f.username}` : `fan ${id}`);

/**
 * KI-Zusammenfassung eines Chats: liest bis zu 300 Nachrichten, setzt den Chat danach wieder auf ungelesen,
 * wenn der Fan zuletzt schrieb, und speichert die Notiz als source = 'ai'.
 */
export async function createAiNote(db: Db, accountId: number, fanId: string, by: string) {
  // Ohne Key gar nicht erst den Chat lesen (jedes Lesen markiert ihn auf OnlyFans als gelesen).
  if (!process.env.ANTHROPIC_API_KEY) throw new AiNotConfigured('ANTHROPIC_API_KEY is not set in Vercel');
  const [{ data: creator }, { data: fan }, template] = await Promise.all([
    db.from('bt_creators').select('username, name').eq('om_account_id', accountId).maybeSingle(),
    db.from('bt_fans').select('username, custom_name').eq('om_account_id', accountId).eq('fan_id', fanId).maybeSingle(),
    loadSetting(db, 'notes_template'),
  ]);
  if (!creator) throw new Error('Unknown creator');

  const messages = await getChatHistory(accountId, fanId, 300);
  const chat = computeChatState(messages);
  // Der Abruf hat den Chat auf OnlyFans als gelesen markiert: sofort zurücksetzen, egal was danach passiert.
  if (chat.fanWroteLast) await markChatUnread(accountId, fanId);
  await saveChatState(db, accountId, fanId, chat).catch(() => undefined);

  const transcript = chatTranscript(messages);
  if (!transcript.count) throw new Error('No chat messages with this fan yet');
  const fields = aiFieldList(parseNotesTemplate(template));
  const ai = await summarizeChat({
    transcript: transcript.text,
    creator: creator.name || creator.username || String(accountId),
    fan: displayFan(fan, fanId),
    fields,
  });
  const normalized = normalizeFields(fields, ai.fields);
  const row = {
    om_account_id: accountId, fan_id: fanId, source: 'ai', title: 'AI summary',
    note: noteText(ai.summary, normalized), summary: ai.summary, fields: normalized, created_by: by, message_count: transcript.count,
  };
  const { data, error } = await db.from('bt_fan_notes').insert(row).select('id, created_at').single();
  if (error) throw new Error(`Notiz speichern: ${error.message}`);
  return { id: data.id as string, created_at: data.created_at as string, summary: ai.summary, fields: normalized, message_count: transcript.count, model: ai.model ?? AI_MODEL };
}
