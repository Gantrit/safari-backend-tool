import { NextResponse } from 'next/server';
import { implicitClient, resolveLogin, siteOrigin } from '@/lib/login';

// „Passwort vergessen“: E-Mail mit Reset-Link, nur für aktive Team-Mitglieder (Auth wird mit dem Social Tracker geteilt,
// Fremde bekommen hier nichts). Antwort ist immer gleich, damit niemand Konten ausprobieren kann.
// Der Link führt über /auth/callback → /auth/session → /account?set=password.
export async function POST(request: Request) {
  let body: { identifier?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'invalid' }, { status: 400 }); }
  let login;
  try { login = await resolveLogin(body.identifier); } catch { return NextResponse.json({ ok: true }); }
  if (login?.member?.active) {
    const { error } = await implicitClient().auth.resetPasswordForEmail(login.email, { redirectTo: `${await siteOrigin()}/auth/callback` });
    if (error && (error.status === 429 || /rate limit/i.test(error.message))) return NextResponse.json({ ok: false, error: 'tooMany' });
    if (error) console.error('reset password email failed', error.message);
  }
  return NextResponse.json({ ok: true });
}
