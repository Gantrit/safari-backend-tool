import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { dict, parseLang } from '@/lib/i18n';

// Sprache pro Anfrage einmal lesen (Cookie "lang", Standard Englisch).
export const getLang = cache(async () => parseLang((await cookies()).get('lang')?.value));
export const getT = cache(async () => dict(await getLang()));
