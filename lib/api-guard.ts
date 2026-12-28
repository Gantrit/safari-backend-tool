import 'server-only';
import { NextResponse } from 'next/server';
import { getTeamMember } from '@/lib/auth';
import type { PageKey } from '@/lib/access';

/** Seiten, auf denen Fans mit Notizen und KI-Zusammenfassung stehen. */
export const FAN_PAGES: PageKey[] = ['spenders', 'fans', 'notes', 'creators', 'subs'];

/** Für API-Routen: angemeldet, im Team und mit Recht auf eine der Seiten. Gibt die Person oder eine fertige Fehlerantwort zurück. */
export async function guard(pages: PageKey[], adminOnly = false) {
  const member = await getTeamMember();
  if ('error' in member) return { res: NextResponse.json({ error: member.error }, { status: member.status }) };
  if (adminOnly ? member.role !== 'admin' : !pages.some(p => member.pages.includes(p))) {
    return { res: NextResponse.json({ error: 'No access' }, { status: 403 }) };
  }
  return { member };
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null;
  } catch {
    return null;
  }
}
