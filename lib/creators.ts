// Creator-Roster: so nennt das Team die Creator (Nina = Angelique), mit ihren OnlyMonsters-Accounts.
// Reine Logik ohne Datenbank (Tests in tests/creators.test.ts); Laden in lib/roster.ts.

export type RosterCreator = {
  slug: string; name: string; alias: string | null; om_account_ids: number[]; active: boolean; sort: number;
  mm_language: 'en' | 'de' | 'es'; plan_due_dow: number; team: string | null; niche: string | null;
};

export const LANGUAGES = ['en', 'de', 'es'] as const;

export function slugify(name: string) {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

/** „Nina (Angelique)“ */
export const rosterLabel = (c: Pick<RosterCreator, 'name' | 'alias'>) => (c.alias ? `${c.name} (${c.alias})` : c.name);

/** Prüft das Formular „Creator bearbeiten / anlegen“. */
export function cleanRosterInput(v: Record<string, unknown>, knownAccounts: number[]): { ok: true; value: Omit<RosterCreator, 'slug'> & { slug: string } } | { ok: false; error: string } {
  const str = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
  const name = str(v.name, 60);
  if (!name) return { ok: false, error: 'name' };
  const slug = typeof v.slug === 'string' && /^[a-z0-9-]{1,40}$/.test(v.slug) ? v.slug : slugify(name);
  if (!slug) return { ok: false, error: 'name' };
  const ids = Array.isArray(v.om_account_ids) ? v.om_account_ids.map(Number).filter(n => Number.isInteger(n) && knownAccounts.includes(n)) : [];
  const lang = LANGUAGES.includes(v.mm_language as never) ? v.mm_language as RosterCreator['mm_language'] : 'en';
  const dow = Number(v.plan_due_dow);
  const sort = Number(v.sort);
  return {
    ok: true,
    value: {
      slug, name, alias: str(v.alias, 60) || null, om_account_ids: [...new Set(ids)], active: v.active !== false,
      sort: Number.isInteger(sort) && sort >= 0 && sort <= 1000 ? sort : 100,
      mm_language: lang, plan_due_dow: Number.isInteger(dow) && dow >= 0 && dow <= 6 ? dow : 0,
      team: str(v.team, 40) || null, niche: str(v.niche, 120) || null,
    },
  };
}

/** Ein OM-Account gehört höchstens zu einem Creator: andere Einträge, die ihn schon haben. */
export function accountConflicts(roster: RosterCreator[], slug: string, ids: number[]) {
  return roster.filter(c => c.slug !== slug && c.om_account_ids.some(id => ids.includes(id))).map(c => c.name);
}

/** OM-Accounts ohne Creator im Roster (z. B. neuer Account in OnlyMonsters). */
export function unassignedAccounts<T extends { om_account_id: number }>(accounts: T[], roster: RosterCreator[]) {
  const used = new Set(roster.flatMap(c => c.om_account_ids));
  return accounts.filter(a => !used.has(a.om_account_id));
}
