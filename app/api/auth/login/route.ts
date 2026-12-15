import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { resolveLogin } from '@/lib/login';

// Anmeldung mit E-Mail oder Benutzername + Passwort. Der Server löst den Benutzernamen auf und meldet mit dem
// Cookie-Client an; die Sitzung landet als Cookie im Browser. Fehler bleiben allgemein („invalid“),
// damit niemand prüfen kann, welche Benutzernamen oder E-Mails es gibt. Erwartbare Fehler kommen mit 200 + ok:false
// (kein roter Netzwerkfehler in der Konsole).
export async function POST(request: Request) {
  let body: { identifier?: unknown; password?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'invalid' }, { status: 400 }); }
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password) return NextResponse.json({ error: 'invalid' }, { status: 400 });
  let login;
  try { login = await resolveLogin(body.identifier); } catch { return NextResponse.json({ error: 'failed' }, { status: 500 }); }
  if (!login) return NextResponse.json({ ok: false, error: 'invalid' });
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: login.email, password });
  if (error) {
    if (error.status === 429 || /rate limit/i.test(error.message)) return NextResponse.json({ ok: false, error: 'tooMany' });
    if (error.code === 'email_not_confirmed') return NextResponse.json({ ok: false, error: 'unconfirmed' });
    return NextResponse.json({ ok: false, error: 'invalid' });
  }
  return NextResponse.json({ ok: true });
}
