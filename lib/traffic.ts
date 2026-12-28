// Auswertung der Social-Tracker-Tabellen (nur lesend). Regeln wie im Social Tracker,
// damit beide Oberflächen dieselben Zahlen zeigen.

export type LinkClickRow = { account_id: string | null; occurred_at: string; source: string; page_views: number | null; clicks: number | null };
export type FunnelDay = { account_id: string; day: string; page_views: number | null; clicks: number | null };

// Checkpoints sind kumulierte Startwerte, keine Klicks eines Tages.
const IGNORED_CLICK_SOURCES = new Set(['onlymonster_checkpoint', 'onlymonster_total']);

function sumKnown(rows: LinkClickRow[], key: 'page_views' | 'clicks') {
  const values = rows.map(r => r[key]).filter((v): v is number => v !== null);
  return values.length ? values.reduce((s, v) => s + v, 0) : null;
}

/**
 * Eine Funnel-Zeile je Account und Tag. GAML liefert Aufrufe und Klicks und gewinnt.
 * Ohne GAML zählen Safari-Redirect (Aufrufe) und OnlyMonsters (Klicks) getrennt,
 * damit nichts doppelt addiert wird.
 */
export function preferredLinkRows(rows: LinkClickRow[], dayOf: (iso: string) => string): FunnelDay[] {
  const groups = new Map<string, LinkClickRow[]>();
  for (const row of rows) {
    if (!row.account_id || IGNORED_CLICK_SOURCES.has(row.source)) continue;
    const key = `${row.account_id}|${dayOf(row.occurred_at)}`;
    const group = groups.get(key);
    if (group) group.push(row); else groups.set(key, [row]);
  }
  return [...groups.entries()].map(([key, group]) => {
    const [account_id, day] = key.split('|');
    const gaml = group.filter(r => r.source === 'gaml');
    if (gaml.length) return { account_id, day, page_views: sumKnown(gaml, 'page_views'), clicks: sumKnown(gaml, 'clicks') };
    const safari = group.filter(r => r.source === 'safari_redirect');
    const om = group.filter(r => r.source === 'onlymonster');
    const other = group.filter(r => r.source !== 'safari_redirect' && r.source !== 'onlymonster');
    return {
      account_id, day,
      page_views: sumKnown(safari.length ? safari : other, 'page_views'),
      clicks: sumKnown(om.length ? om : other, 'clicks'),
    };
  });
}

export type TrackerSubCategory = 'new' | 'returning' | 'unclassified';

// Wie im Social Tracker: Aktion aus dem gespeicherten OnlyMonsters-Rohdatensatz (raw.subscription.action).
export function trackerSubCategory(action: unknown): TrackerSubCategory {
  if (typeof action !== 'string') return 'unclassified';
  const a = action.trim().toLowerCase();
  return a === 'subscribe' ? 'new' : a === 'return' ? 'returning' : 'unclassified';
}

export type FollowerRow = { account_id: string; metric_date: string; followers: number | null; source: string };

// Follower-Verlauf je Account: pro Tag ein Wert, bei Instagram nur RocketAPI (wie im Tracker).
export function followerHistory(rows: FollowerRow[], platformOf: (accountId: string) => string | undefined) {
  const priority = ['rocketapi', 'socialview', 'legacy'];
  const rank = (s: string) => { const i = priority.indexOf(s); return i < 0 ? priority.length : i; };
  const best = new Map<string, FollowerRow>();
  for (const row of rows) {
    if (row.followers === null || row.source === 'instagram') continue;
    if (platformOf(row.account_id) === 'INSTAGRAM' && row.source !== 'rocketapi') continue;
    const key = `${row.account_id}|${row.metric_date}`;
    const current = best.get(key);
    if (!current || rank(row.source) < rank(current.source)) best.set(key, row);
  }
  const byAccount = new Map<string, { day: string; followers: number }[]>();
  for (const row of [...best.values()].sort((a, b) => a.metric_date.localeCompare(b.metric_date))) {
    const point = { day: row.metric_date, followers: row.followers! };
    const list = byAccount.get(row.account_id);
    if (list) list.push(point); else byAccount.set(row.account_id, [point]);
  }
  return byAccount;
}
