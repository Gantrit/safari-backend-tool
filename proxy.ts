import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

// Leitet nicht angemeldete Besucher zum Login. Die Team-Prüfung (Admin/Chatter)
// passiert serverseitig in den Seiten und per RLS in der Datenbank.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(items) {
        items.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        items.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  // getClaims prüft das JWT lokal und frischt abgelaufene Sitzungen auf; spart die Rundreise von getUser.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ? data.claims : null;
  const path = request.nextUrl.pathname;
  const isPublic = path.startsWith('/login') || path.startsWith('/auth/') || path.startsWith('/not-authorized') || path.startsWith('/api/');
  if (!user && !isPublic) {
    const target = request.nextUrl.clone(); target.pathname = '/login'; target.search = '';
    return NextResponse.redirect(target);
  }
  if (user && path === '/login') {
    const target = request.nextUrl.clone(); target.pathname = '/'; target.search = '';
    return NextResponse.redirect(target);
  }
  return response;
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'] };
