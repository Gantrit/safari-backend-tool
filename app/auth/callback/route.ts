import { NextResponse } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { afterLinkPath } from '@/lib/access';

// Ziel aller Links aus E-Mails (Redirect-URL in Supabase: …/auth/callback).
// - E-Mail-Link vom Login-Formular: ?code=… (PKCE) → Sitzung tauschen.
// - Vorlagen mit token_hash: ?token_hash=…&type=… → verifyOtp (recovery/invite → Passwort setzen).
// - Einladung, Passwort-Reset, Login-Link aus Settings (Implicit Flow): Supabase hängt die Tokens als #access_token=…&type=…
//   an. Das Fragment erreicht den Server nicht; die Weiterleitung nach /auth/session behält es, dort setzt der Browser die Sitzung.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type') as EmailOtpType | null;
  if (code || (tokenHash && type)) {
    const supabase = await createClient();
    const { error } = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : await supabase.auth.verifyOtp({ token_hash: tokenHash!, type: type! });
    if (!error) return NextResponse.redirect(new URL(code ? '/' : afterLinkPath(type), url.origin));
    return NextResponse.redirect(new URL('/login?error=link', url.origin));
  }
  if (url.searchParams.get('error')) return NextResponse.redirect(new URL('/login?error=link', url.origin));
  return NextResponse.redirect(new URL('/auth/session', url.origin));
}
