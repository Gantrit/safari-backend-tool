import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// Abmelden nur auf diesem Gerät (scope local): das Login wird mit dem Social Tracker geteilt,
// dort und auf anderen Geräten bleibt man angemeldet.
export async function POST(request: Request) {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: 'local' });
  return NextResponse.redirect(new URL('/login', request.url), { status: 303 });
}
