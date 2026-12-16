// Auswertungen für Insights, Umsatz, Neue-Sub-Analyse und Alarme. Reine Logik ohne Datenbank (testbar).
// Leitprinzip (Tan): nicht nur Zahlen zeigen, sondern gegen Zielwerte prüfen und sagen, was zu tun ist.
import type { Targets } from './targets.ts';

export type Level = 'bad' | 'warn' | 'ok';
export type Area = 'welcome' | 'messages' | 'newsubs' | 'chatter' | 'fans' | 'notes' | 'revenue';
export type Finding = { id: string; level: Level; area: Area; code: string; p: Record<string, string | number>; href: string };

const HOUR = 3600_000;
const DAY = 86400_000;
export const isSaleType = (type: string | null | undefined) => !!type && /^(payment for|post purchase|live stream)/i.test(type);
export const isTipType = (type: string | null | undefined) => !!type && /^tip/i.test(type);
export const isSubType = (type: string | null | undefined) => !!type && /subscription/i.test(type);
/** Käufe im Sinne von „hat gekauft“: PPV/Posts/Livestream und Trinkgeld, keine Abo-Zahlungen. */
export const isPurchaseType = (type: string | null | undefined) => isSaleType(type) || isTipType(type);

export type SubRow = { om_account_id: number; fan_id: string; subscribed_at: string; expires_at?: string | null; price_gross?: number | null; action: string | null; type: string | null };
export type TxRow = { om_account_id: number; fan_id: string | null; amount: number; type: string | null; occurred_at: string };

/** Montag (YYYY-MM-DD) der Woche eines Kalendertags. */
export function weekStart(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  const wd = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - wd * DAY).toISOString().slice(0, 10);
}

// ---------- Neue Subs → erster Kauf ----------
export type Conversion = { subs: number; buyers: number; revenue: number; big: number; low: number; active: number; expired: number; firstBuyHours: number[] };

/**
 * Für neue Abos (Erst-Abos): wer hat innerhalb von `days` Tagen nach dem Abo etwas gekauft (PPV, Post, Trinkgeld).
 * Umsatz = alle Käufe dieser Fans seit dem Abo (bis jetzt). Big/Low Spender wie CreatorHero.
 */
export function conversion(subs: SubRow[], txs: TxRow[], opts: { days: number; bigMin: number; lowMax: number; now: number }): Conversion {
  const byFan = new Map<string, TxRow[]>();
  for (const t of txs) {
    if (!t.fan_id || !isPurchaseType(t.type)) continue;
    const k = `${t.om_account_id}:${t.fan_id}`;
    (byFan.get(k) ?? byFan.set(k, []).get(k)!).push(t);
  }
  const out: Conversion = { subs: 0, buyers: 0, revenue: 0, big: 0, low: 0, active: 0, expired: 0, firstBuyHours: [] };
  for (const s of subs) {
    out.subs++;
    const since = Date.parse(s.subscribed_at) - 5 * 60_000;
    const list = (byFan.get(`${s.om_account_id}:${s.fan_id}`) ?? []).filter(t => Date.parse(t.occurred_at) >= since);
    const spent = list.reduce((a, t) => a + Number(t.amount), 0);
    const first = list.map(t => Date.parse(t.occurred_at)).sort((a, b) => a - b)[0];
    if (first !== undefined && first - since <= opts.days * DAY) { out.buyers++; out.firstBuyHours.push(Math.max(0, (first - Date.parse(s.subscribed_at)) / HOUR)); }
    out.revenue += spent;
    if (spent >= opts.bigMin) out.big++;
    else if (spent > 0 && spent <= opts.lowMax) out.low++;
    if (s.expires_at) { if (Date.parse(s.expires_at) > opts.now) out.active++; else out.expired++; }
  }
  return out;
}

/** Wöchentliche Kohorten: Abos je Woche (Montag) und wie viele davon innerhalb von `days` Tagen gekauft haben. */
export function weeklyCohorts(subs: SubRow[], txs: TxRow[], dayOf: (iso: string) => string, opts: { days: number; bigMin: number; lowMax: number; now: number }) {
  const weeks = new Map<string, SubRow[]>();
  for (const s of subs) { const w = weekStart(dayOf(s.subscribed_at)); (weeks.get(w) ?? weeks.set(w, []).get(w)!).push(s); }
  return [...weeks.entries()].sort(([a], [b]) => (a < b ? 1 : -1)).map(([week, list]) => {
    const c = conversion(list, txs, opts);
    // Woche noch nicht „reif“: das Kaufzeitfenster der letzten Abos läuft noch.
    const newest = Math.max(...list.map(s => Date.parse(s.subscribed_at)));
    return { week, ...c, maturing: newest + opts.days * DAY > opts.now };
  });
}

// ---------- Umsatz nach Quelle, alt vs. neu ----------
export type Source = 'messages' | 'tips' | 'subscriptions' | 'posts' | 'streams' | 'other';
export function sourceOf(type: string | null | undefined): Source {
  if (!type) return 'other';
  if (/^payment for message/i.test(type)) return 'messages';
  if (/^tip/i.test(type)) return 'tips';
  if (/subscription/i.test(type)) return 'subscriptions';
  if (/^post purchase/i.test(type)) return 'posts';
  if (/^live stream/i.test(type)) return 'streams';
  return 'other';
}
export const SOURCES: Source[] = ['messages', 'tips', 'subscriptions', 'posts', 'streams', 'other'];

/**
 * Neuer Sub = erstes Abo beim Creator höchstens `newDays` Tage vor der Zahlung. Ohne bekanntes erstes Abo
 * (vor Beginn der geladenen Historie) gilt der Fan als alter Sub.
 */
export function revenueSplit(txs: TxRow[], firstSub: Map<string, string>, newDays = 30) {
  const bySource = Object.fromEntries(SOURCES.map(s => [s, { total: 0, fresh: 0, old: 0, count: 0 }])) as Record<Source, { total: number; fresh: number; old: number; count: number }>;
  let fresh = 0, old = 0;
  for (const t of txs) {
    const amount = Number(t.amount) || 0;
    const first = t.fan_id ? firstSub.get(`${t.om_account_id}:${t.fan_id}`) : undefined;
    const isNew = !!first && Date.parse(t.occurred_at) - Date.parse(first) <= newDays * DAY && Date.parse(t.occurred_at) >= Date.parse(first) - 5 * 60_000;
    const b = bySource[sourceOf(t.type)];
    b.total += amount; b.count++;
    if (isNew) { b.fresh += amount; fresh += amount; } else { b.old += amount; old += amount; }
  }
  return { bySource, fresh, old, total: fresh + old };
}

/** Top-Spender im Zeitraum (ohne Abo-Zahlungen), mit Anteil Trinkgeld/PPV. */
export function topSpenders(txs: TxRow[], limit = 10) {
  const map = new Map<string, { om_account_id: number; fan_id: string; total: number; sales: number; tips: number; count: number; last: string }>();
  for (const t of txs) {
    if (!t.fan_id || !isPurchaseType(t.type)) continue;
    const k = `${t.om_account_id}:${t.fan_id}`;
    const e = map.get(k) ?? { om_account_id: t.om_account_id, fan_id: t.fan_id, total: 0, sales: 0, tips: 0, count: 0, last: t.occurred_at };
    e.total += Number(t.amount) || 0; e.count++;
    if (isTipType(t.type)) e.tips += Number(t.amount) || 0; else e.sales += Number(t.amount) || 0;
    if (t.occurred_at > e.last) e.last = t.occurred_at;
    map.set(k, e);
  }
  return [...map.values()].sort((a, b) => b.total - a.total).slice(0, limit);
}

// ---------- Fan-Segmente und Priorität ----------
export type FanSummary = {
  om_account_id: number; fan_id: string; total: number; sales: number; tips: number; sales_count: number;
  last_tx_at: string | null; last_sale_at: string | null; first_purchase_at: string | null;
  first_sub_at: string | null; last_sub_at: string | null; expires_at: string | null; last_sub_type: string | null; last_sub_price: number | null;
  last_purchase_at?: string | null; last_join_at?: string | null; first_sub_is_return?: boolean | null;
};
export type Segment = 'whale' | 'big' | 'buyer' | 'trial' | 'nonbuyer';
export const SEGMENTS: Segment[] = ['whale', 'big', 'buyer', 'trial', 'nonbuyer'];

export function segmentOf(f: Pick<FanSummary, 'total' | 'sales' | 'tips' | 'last_sub_type' | 'last_sub_price'>, t: Pick<Targets, 'whale_min_spend' | 'big_spender_min'>): Segment {
  const spent = Number(f.sales) + Number(f.tips);
  if (spent >= t.whale_min_spend) return 'whale';
  if (spent >= t.big_spender_min) return 'big';
  if (spent > 0) return 'buyer';
  if (!(Number(f.last_sub_price) > 0) && f.last_sub_type && f.last_sub_type !== 'regular') return 'trial';
  return 'nonbuyer';
}

export const isActiveSub = (f: Pick<FanSummary, 'expires_at'>, now: number) => !f.expires_at || Date.parse(f.expires_at) > now;

export type FanFlags = { noPpvDays: number | null; waitingMin: number | null; activeChat: boolean };
/**
 * Priorität: zuerst wartende Fans (je länger, desto höher), dann Ausgaben, aktive Chats, und Big Spender, die lange keinen PPV kauften.
 * Ergebnis ist eine Zahl zum Sortieren, keine Kennzahl für Menschen.
 */
export function priorityScore(f: Pick<FanSummary, 'sales' | 'tips'>, flags: FanFlags, t: Pick<Targets, 'whale_no_ppv_days' | 'big_spender_min'>) {
  const spent = Number(f.sales) + Number(f.tips);
  let score = Math.log10(1 + spent) * 100;
  if (flags.waitingMin != null) score += 300 + Math.min(flags.waitingMin, 120) * 2;
  if (flags.activeChat) score += 80;
  if (spent >= t.big_spender_min && (flags.noPpvDays == null || flags.noPpvDays >= t.whale_no_ppv_days)) score += 120;
  return Math.round(score);
}

// ---------- Alarme ----------
/**
 * Welche aktiven Chats beim Abgleich gelesen werden: nur Chats, deren Stand älter als `staleMin` ist,
 * nie gelesene zuerst, dann der älteste Stand; bei gleichem Stand höhere Ausgaben zuerst.
 */
export function pickChatsToRefresh(ids: string[], updatedAt: Map<string, number>, spent: Map<string, number>, now: number, staleMin = 15) {
  return [...new Set(ids)]
    .filter(id => !updatedAt.has(id) || now - updatedAt.get(id)! >= staleMin * 60_000)
    .sort((a, b) => (updatedAt.get(a) ?? 0) - (updatedAt.get(b) ?? 0) || (spent.get(b) ?? 0) - (spent.get(a) ?? 0));
}

/** Zuletzt aktiv: jüngstes bekanntes Lebenszeichen des Fans (Nachricht, Kauf, Abo). */
export function lastActiveAt(f: Pick<FanSummary, 'last_purchase_at' | 'last_join_at'>, chat: Pick<ChatStateRow, 'last_fan_msg_at'> | undefined): string | null {
  // Auto-Verlängerungen zählen nicht als Aktivität: nur Fan-Nachricht, Kauf/Trinkgeld, (erneutes) Abonnieren.
  const list = [chat?.last_fan_msg_at, f.last_purchase_at, f.last_join_at].filter((x): x is string => !!x && Number.isFinite(Date.parse(x)));
  return list.length ? list.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b)) : null;
}

/**
 * Letzter Chat (Definition Tan, 6.12.): letzte Nachricht VOM Fan (geschrieben oder geantwortet).
 * Eigene Nachrichten und angesehene Mass Messages zählen nicht.
 * - at: Zeitpunkt der letzten Fan-Nachricht
 * - older: in den gelesenen Nachrichten keine Fan-Nachricht, sie ist älter als `iso` (älteste gelesene Nachricht)
 * - never: ganzer Chat gelesen, der Fan hat nie geschrieben
 * - pending: Chat noch nicht gelesen (holt der nächste Abgleich)
 */
export type LastChat = { kind: 'at' | 'older'; iso: string } | { kind: 'never' | 'pending' };
export function lastChatOf(chat: Pick<ChatStateRow, 'last_fan_msg_at'> & Partial<Pick<ChatStateRow, 'fan_scan_at' | 'scanned_from' | 'scan_complete'>> | undefined): LastChat {
  if (chat?.last_fan_msg_at) return { kind: 'at', iso: chat.last_fan_msg_at };
  if (!chat?.fan_scan_at) return { kind: 'pending' };
  if (chat.scan_complete || !chat.scanned_from) return { kind: 'never' };
  return { kind: 'older', iso: chat.scanned_from };
}

const later = (a: string | null | undefined, b: string | null | undefined) =>
  !a ? b ?? null : !b ? a : Date.parse(b) > Date.parse(a) ? b : a;

/**
 * Neuer Chat-Stand mit dem gespeicherten zusammenführen: Zeitpunkte gehen nie zurück (ein kurzer Abruf mit wenigen
 * Nachrichten darf eine ältere, bekannte Fan-Nachricht nicht löschen).
 */
type ChatCore = Pick<ChatStateRow, 'last_fan_msg_at' | 'last_our_msg_at' | 'last_ppv_sent_at' | 'last_ppv_price'>;
export function mergeChatState(prev: Partial<ChatCore> | null | undefined, next: ChatCore): ChatCore {
  if (!prev) return next;
  const ppv = later(prev.last_ppv_sent_at, next.last_ppv_sent_at);
  return {
    ...next,
    last_fan_msg_at: later(prev.last_fan_msg_at, next.last_fan_msg_at),
    last_our_msg_at: later(prev.last_our_msg_at, next.last_our_msg_at),
    last_ppv_sent_at: ppv,
    last_ppv_price: ppv && ppv === next.last_ppv_sent_at ? next.last_ppv_price : prev.last_ppv_price ?? next.last_ppv_price,
  };
}

export type WelcomeRow = {
  om_account_id: number; fan_id: string; subscribed_at: string; status: string; welcome_sent_at: string | null;
  last_outgoing_at: string | null; followups: number | null; first_fan_reply_at: string | null; last_chatter_id: number | null;
};
export type ChatStateRow = { om_account_id: number; fan_id: string; last_fan_msg_at: string | null; last_our_msg_at: string | null; last_ppv_sent_at: string | null; last_ppv_price: number | null; fan_scan_at?: string | null; scanned_from?: string | null; scan_complete?: boolean | null };
export type Alert = { kind: 'fan_waiting' | 'ppv_waiting' | 'welcome_missing' | 'seen_no_followup' | 'whale_no_ppv' | 'notes_missing'; om_account_id: number; fan_id: string; since: string; minutes: number; level: Level; extra?: Record<string, string | number> };

export function fanAlerts(chats: ChatStateRow[], t: Pick<Targets, 'fan_wait_alert_min' | 'ppv_followup_min' | 'response_time_max_sec'>, now: number, maxAgeHours = 24): Alert[] {
  const out: Alert[] = [];
  for (const c of chats) {
    if (!c.last_fan_msg_at) continue;
    const fanAt = Date.parse(c.last_fan_msg_at);
    if (c.last_our_msg_at && Date.parse(c.last_our_msg_at) >= fanAt) continue;
    const minutes = (now - fanAt) / 60_000;
    if (minutes > maxAgeHours * 60) continue;
    const afterPpv = !!c.last_ppv_sent_at && Date.parse(c.last_ppv_sent_at) <= fanAt && fanAt - Date.parse(c.last_ppv_sent_at) < 6 * HOUR;
    const threshold = afterPpv ? t.ppv_followup_min : t.fan_wait_alert_min;
    if (minutes < threshold) continue;
    out.push({
      kind: afterPpv ? 'ppv_waiting' : 'fan_waiting', om_account_id: c.om_account_id, fan_id: c.fan_id, since: c.last_fan_msg_at,
      minutes: Math.round(minutes), level: minutes >= threshold * 2 ? 'bad' : 'warn',
      extra: afterPpv && c.last_ppv_price ? { price: Number(c.last_ppv_price) } : undefined,
    });
  }
  return out.sort((a, b) => b.minutes - a.minutes);
}

export function welcomeAlerts(rows: WelcomeRow[], firstTime: Set<string>, t: Pick<Targets, 'welcome_alert_after_min' | 'followup_after_seen_min'>, now: number): Alert[] {
  const out: Alert[] = [];
  for (const w of rows) {
    const key = `${w.om_account_id}:${w.fan_id}`;
    const ageMin = (now - Date.parse(w.subscribed_at)) / 60_000;
    if (w.status === 'no_message' && firstTime.has(key) && ageMin >= t.welcome_alert_after_min) {
      out.push({ kind: 'welcome_missing', om_account_id: w.om_account_id, fan_id: w.fan_id, since: w.subscribed_at, minutes: Math.round(ageMin), level: ageMin >= t.welcome_alert_after_min * 4 ? 'bad' : 'warn' });
    }
    if (w.status === 'seen' && (w.followups ?? 0) === 0 && w.welcome_sent_at) {
      const m = (now - Date.parse(w.last_outgoing_at ?? w.welcome_sent_at)) / 60_000;
      if (m >= t.followup_after_seen_min) out.push({ kind: 'seen_no_followup', om_account_id: w.om_account_id, fan_id: w.fan_id, since: w.welcome_sent_at, minutes: Math.round(m), level: 'warn' });
    }
  }
  return out.sort((a, b) => a.minutes - b.minutes);
}

// ---------- Insights (Klartext-Befunde gegen Zielwerte) ----------
export type CreatorWelcome = { creator: string; id: number; subs: number; checked: number; replied: number; noMessage: number; seenNoFollowup: number };
export type CreatorMass = { creator: string; id: number; sent: number; viewed: number; purchased: number; revenue: number; count: number; viewedKnown: number };
export type ChatterWeek = { name: string; id: number; shifts: number; ppvSent: number; ppvSold: number; replySum: number; replyCount: number; revenue: number };
export type ScriptRow = { creator: string; id: number; text: string; sent: number; purchased: number; revenue: number; viewed: number | null; kind: string };

export type InsightInput = {
  welcome: CreatorWelcome[];
  mass: CreatorMass[];
  scripts: ScriptRow[];
  trial: { creator: string; id: number; subs: number; buyers: number }[];
  chatters: ChatterWeek[];
  whalesNoPpv: number;
  notes: { total: number; complete: number; checked: number };
  revenue: { now: number; prev: number };
  newSubs: { now: number; prev: number };
};

const rate = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);
const r1 = (v: number) => Math.round(v * 10) / 10;

export function buildFindings(d: InsightInput, t: Targets): Finding[] {
  const out: Finding[] = [];
  const push = (f: Finding) => out.push(f);

  for (const w of d.welcome) {
    const rr = rate(w.replied, w.checked);
    if (rr !== null && w.checked >= 5) {
      push({ id: `welcome-rate-${w.id}`, level: rr < t.welcome_reply_rate_min * 0.5 ? 'bad' : rr < t.welcome_reply_rate_min ? 'warn' : 'ok', area: 'welcome',
        code: rr < t.welcome_reply_rate_min ? 'welcome_rate_low' : 'welcome_rate_ok', p: { creator: w.creator, rate: r1(rr), target: t.welcome_reply_rate_min, subs: w.checked, replied: w.replied }, href: `/welcome` });
    }
    if (w.noMessage > t.welcome_missing_max) {
      push({ id: `welcome-missing-${w.id}`, level: 'bad', area: 'welcome', code: 'welcome_missing', p: { creator: w.creator, n: w.noMessage, subs: w.checked }, href: `/subs?fc=${w.id}&status=no_message&group=first` });
    }
    if (w.seenNoFollowup > 0) {
      push({ id: `welcome-followup-${w.id}`, level: 'warn', area: 'welcome', code: 'welcome_no_followup', p: { creator: w.creator, n: w.seenNoFollowup }, href: `/alerts` });
    }
  }

  for (const m of d.mass) {
    if (m.viewedKnown >= 100) {
      const vr = rate(m.viewed, m.viewedKnown)!;
      push({ id: `mass-view-${m.id}`, level: vr < t.mass_view_rate_min * 0.5 ? 'bad' : vr < t.mass_view_rate_min ? 'warn' : 'ok', area: 'messages',
        code: vr < t.mass_view_rate_min ? 'mass_view_low' : 'mass_view_ok', p: { creator: m.creator, rate: r1(vr), target: t.mass_view_rate_min, sent: m.viewedKnown, viewed: m.viewed, count: m.count }, href: `/messages?fc=${m.id}` });
    }
    if (m.sent >= 100) {
      const pr = rate(m.purchased, m.sent)!;
      if (pr < t.mass_purchase_rate_min) push({ id: `mass-buy-${m.id}`, level: 'warn', area: 'messages', code: 'mass_buy_low', p: { creator: m.creator, rate: r1(pr), target: t.mass_purchase_rate_min, sent: m.sent, purchased: m.purchased }, href: `/messages?fc=${m.id}` });
    }
  }
  const ranked = d.scripts.filter(s => s.sent >= 50).sort((a, b) => b.revenue - a.revenue || b.purchased - a.purchased);
  if (ranked.length >= 2) {
    const best = ranked[0], worst = ranked[ranked.length - 1];
    push({ id: 'script-best', level: 'ok', area: 'messages', code: 'script_best', p: { creator: best.creator, text: best.text.slice(0, 60), revenue: Math.round(best.revenue), purchased: best.purchased, sent: best.sent }, href: '/messages' });
    if (worst.revenue === 0) push({ id: 'script-worst', level: 'warn', area: 'messages', code: 'script_zero', p: { n: ranked.filter(s => s.revenue === 0).length, total: ranked.length }, href: '/messages?sort=worst' });
  }

  const tSubs = d.trial.reduce((a, x) => a + x.subs, 0), tBuy = d.trial.reduce((a, x) => a + x.buyers, 0);
  if (tSubs >= 10) {
    const tr = rate(tBuy, tSubs)!;
    push({ id: 'trial-all', level: tr < t.trial_buy_rate_min * 0.5 ? 'bad' : tr < t.trial_buy_rate_min ? 'warn' : 'ok', area: 'newsubs',
      code: tr < t.trial_buy_rate_min ? 'trial_low' : 'trial_ok', p: { rate: r1(tr), target: t.trial_buy_rate_min, subs: tSubs, buyers: tBuy, days: t.trial_buy_days, per100: r1(tr) }, href: '/revenue#newsubs' });
    for (const x of d.trial) {
      if (x.subs >= 20 && x.buyers === 0) push({ id: `trial-zero-${x.id}`, level: 'bad', area: 'newsubs', code: 'trial_zero', p: { creator: x.creator, subs: x.subs, days: t.trial_buy_days }, href: `/revenue?fc=${x.id}#newsubs` });
    }
  }

  for (const c of d.chatters) {
    if (c.replyCount >= 10) {
      const avg = c.replySum / c.replyCount;
      if (avg > t.response_time_max_sec) push({ id: `chatter-slow-${c.id}`, level: avg > t.response_time_max_sec * 2 ? 'bad' : 'warn', area: 'chatter', code: 'chatter_slow', p: { name: c.name, sec: Math.round(avg), target: t.response_time_max_sec }, href: '/chatter' });
    }
    if (c.shifts > 0) {
      const per = c.ppvSent / c.shifts;
      if (per < t.ppv_sent_per_shift_min) push({ id: `chatter-ppv-${c.id}`, level: per < t.ppv_sent_per_shift_min * 0.5 ? 'bad' : 'warn', area: 'chatter', code: 'chatter_few_ppv', p: { name: c.name, per: r1(per), target: t.ppv_sent_per_shift_min, sent: c.ppvSent, shifts: c.shifts }, href: '/chatter' });
      if (c.ppvSent >= 10) {
        const br = rate(c.ppvSold, c.ppvSent)!;
        if (br < t.ppv_buy_rate_min) push({ id: `chatter-buy-${c.id}`, level: 'warn', area: 'chatter', code: 'chatter_low_buy', p: { name: c.name, rate: r1(br), target: t.ppv_buy_rate_min, sold: c.ppvSold, sent: c.ppvSent }, href: '/chatter' });
      }
    }
  }

  if (d.whalesNoPpv > 0) push({ id: 'whales-no-ppv', level: 'warn', area: 'fans', code: 'whales_no_ppv', p: { n: d.whalesNoPpv, days: t.whale_no_ppv_days }, href: '/fans?view=nosale' });

  if (d.notes.checked >= 5) {
    const nr = rate(d.notes.complete, d.notes.checked)!;
    if (nr < t.notes_complete_min) push({ id: 'notes', level: nr < t.notes_complete_min * 0.5 ? 'bad' : 'warn', area: 'notes', code: 'notes_incomplete', p: { rate: r1(nr), target: t.notes_complete_min, complete: d.notes.complete, checked: d.notes.checked }, href: '/alerts#notes' });
  }

  if (d.revenue.prev > 0) {
    const ch = ((d.revenue.now - d.revenue.prev) / d.revenue.prev) * 100;
    if (ch <= -20) push({ id: 'revenue-down', level: ch <= -40 ? 'bad' : 'warn', area: 'revenue', code: 'revenue_down', p: { pct: Math.round(-ch), now: Math.round(d.revenue.now), prev: Math.round(d.revenue.prev) }, href: '/revenue' });
    else if (ch >= 20) push({ id: 'revenue-up', level: 'ok', area: 'revenue', code: 'revenue_up', p: { pct: Math.round(ch), now: Math.round(d.revenue.now), prev: Math.round(d.revenue.prev) }, href: '/revenue' });
  }

  const order: Record<Level, number> = { bad: 0, warn: 1, ok: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

// ---------- Alerts als To-do-Liste ----------
export type TodoType = 'reply' | 'welcome' | 'followup' | 'whales' | 'notes';
export const TODO_TYPES: TodoType[] = ['reply', 'welcome', 'followup', 'whales', 'notes'];
export const todoTypeOf = (k: Alert['kind']): TodoType | null =>
  k === 'fan_waiting' || k === 'ppv_waiting' ? 'reply' : k === 'welcome_missing' ? 'welcome' : k === 'seen_no_followup' ? 'followup' : k === 'whale_no_ppv' ? 'whales' : k === 'notes_missing' ? 'notes' : null;
const KIND_RANK: Record<Alert['kind'], number> = { ppv_waiting: 0, fan_waiting: 1, welcome_missing: 2, seen_no_followup: 3, whale_no_ppv: 4, notes_missing: 5 };

/**
 * Reihenfolge der To-do-Liste: rote Einträge (doppelte Schwelle überschritten) vor gelben, dann nach Art
 * (wartet nach PPV, wartet, Welcome fehlt, Follow-up, Big Spender), dann höhere Ausgaben, dann länger wartend.
 */
export function sortTodos<T extends Pick<Alert, 'kind' | 'level' | 'minutes'>>(list: T[], spentOf: (a: T) => number) {
  // Big Spender und Notizen sind nie „rot dringend“: sie warten nicht auf eine Antwort.
  const urgent = (a: T) => (a.level === 'bad' && a.kind !== 'whale_no_ppv' && a.kind !== 'notes_missing' ? 0 : 1);
  return [...list].sort((a, b) => urgent(a) - urgent(b) || KIND_RANK[a.kind] - KIND_RANK[b.kind]
    || spentOf(b) - spentOf(a) || b.minutes - a.minutes);
}
