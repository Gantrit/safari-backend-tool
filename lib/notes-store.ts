import 'server-only';
import type { createAdminClient } from '@/lib/supabase/server';
import { getChatHistory, getFanNotes, markChatUnread, type OmFanNote } from '@/lib/om';
import { computeChatState } from '@/lib/welcome';
import { parseNotesTemplate } from '@/lib/targets';
import { aiFieldList, chatTranscript, noteText, normalizeFields } from '@/lib/fan-notes';
import { summarizeChat, AI_MODEL, AiNotConfigured } from '@/lib/ai-notes';
import { loadSetting, saveChatState } from '@/lib/sync';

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
