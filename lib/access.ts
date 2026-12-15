// Rollen und Seitenrechte. Reine Logik ohne Datenbank, damit sie getestet werden kann.
// - Admin sieht alles, auch Settings.
// - Chatter sieht standardmäßig die Backend-Seiten; Traffic wird pro Person freigeschaltet.
// - pages = null heißt „Standard der Rolle“; eine Liste überschreibt den Standard.

export type TeamRole = 'admin' | 'chatter';
export const ROLES: TeamRole[] = ['admin', 'chatter'];

export type PageKey = 'insights' | 'alerts' | 'overview' | 'subs' | 'welcome' | 'fans' | 'messages' | 'revenue' | 'chatter' | 'traffic' | 'notes' | 'creators' | 'massplan';
export const PAGES: PageKey[] = ['insights', 'alerts', 'notes', 'creators', 'massplan', 'overview', 'subs', 'welcome', 'fans', 'messages', 'revenue', 'chatter', 'traffic'];
export const PAGE_PATH: Record<PageKey, string> = {
  insights: '/insights', alerts: '/alerts', overview: '/', subs: '/subs', welcome: '/welcome', fans: '/fans', messages: '/messages',
  revenue: '/revenue', chatter: '/chatter', traffic: '/traffic', notes: '/notes', creators: '/creators', massplan: '/mass-plan',
};
export const DEFAULT_PAGES: Record<TeamRole, PageKey[]> = {
  admin: PAGES,
  // Chatter: Alarme, Notizen und Fan-Prioritätenliste sind ihre Arbeitslisten; Insights/Umsatz bleiben beim Admin.
  // Creator-Tab (Fan-Notizen) und MM-Plan (Tan 15.12.) gehören ebenfalls zur Arbeit der Chatter.
  chatter: ['alerts', 'notes', 'creators', 'massplan', 'overview', 'subs', 'welcome', 'fans', 'chatter'],
};

export type Access = { role: TeamRole; pages: string[] | null };

export const isRole = (v: unknown): v is TeamRole => v === 'admin' || v === 'chatter';
export const isPage = (v: unknown): v is PageKey => typeof v === 'string' && (PAGES as string[]).includes(v);

export function allowedPages(a: Access): PageKey[] {
  if (a.role === 'admin') return PAGES;
  if (!a.pages) return DEFAULT_PAGES[a.role];
  return PAGES.filter(p => a.pages!.includes(p));
}

export const canSee = (a: Access, page: PageKey) => allowedPages(a).includes(page);

/** Erste Seite, die jemand sehen darf (Ziel, wenn eine Seite gesperrt ist). */
export const homeFor = (a: Access) => { const p = allowedPages(a)[0]; return p ? PAGE_PATH[p] : null; };

/** Seitenliste speichern: gleich dem Rollenstandard → null (folgt späteren Änderungen am Standard). */
export function normalizePages(role: TeamRole, pages: string[]): string[] | null {
  if (role === 'admin') return null;
  const clean = PAGES.filter(p => pages.includes(p));
  const def = DEFAULT_PAGES[role];
  return clean.length === def.length && clean.every(p => def.includes(p)) ? null : clean;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function normalizeEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  return EMAIL.test(e) && e.length <= 254 ? e : null;
}

export type Member = { email: string; name: string | null; role: TeamRole; active: boolean; pages: string[] | null };
export type Change = { role?: TeamRole; active?: boolean; pages?: string[] | null; remove?: boolean };

/**
 * Prüft eine Änderung am Team. Regeln: niemand ändert die eigene Rolle oder sperrt/entfernt sich selbst,
 * und es bleibt immer mindestens ein aktiver Admin.
 */
export function checkChange(actor: string, members: Member[], target: string, change: Change): string | null {
  const m = members.find(x => x.email === target);
  if (!m) return 'not_found';
  const self = actor === target;
  if (self && (change.remove || change.active === false || (change.role && change.role !== m.role))) return 'self';
  const after = change.remove ? null : { ...m, ...('role' in change && change.role ? { role: change.role } : {}), ...('active' in change && change.active !== undefined ? { active: change.active } : {}) };
  const adminsLeft = members.filter(x => x.email !== target && x.role === 'admin' && x.active).length + (after && after.role === 'admin' && after.active ? 1 : 0);
  if (adminsLeft === 0) return 'last_admin';
  return null;
}
