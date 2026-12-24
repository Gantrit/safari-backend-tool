import { NextResponse } from 'next/server';
import { guard, readJson } from '@/lib/api-guard';
import { createAdminClient } from '@/lib/supabase/server';
import { cleanEntryInput, cleanScriptInput } from '@/lib/scripts';

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{1,40}$/i.test(v);

// Scripts, Antworten, Leitfaden und Wortliste pflegen (nur Admin). Gelesen wird direkt auf der Seite (RLS).
export async function POST(request: Request) {
  const g = await guard(['scripts'], true);
  if (g.res) return g.res;
  const body = await readJson(request);
  if (!body) return bad('Invalid request');
  if (body.id != null && !isId(body.id)) return bad('Invalid request');
  const id = body.id as string | null | undefined;
  const db = createAdminClient();
  const stamp = { updated_by: g.member.email, updated_at: new Date().toISOString() };

  const save = async (table: 'bt_scripts' | 'bt_script_entries', row: Record<string, unknown>) => {
    const { data, error } = id
      ? await db.from(table).update({ ...row, ...stamp }).eq('id', id).select('id')
      : await db.from(table).insert({ ...row, active: true, ...stamp }).select('id');
    if (error) return bad(error.message, 500);
    return data?.length ? NextResponse.json({ ok: true, id: data[0].id }) : bad('Not found', 404);
  };

  switch (body.action) {
    case 'script-save': {
      const v = cleanScriptInput(body);
      if ('error' in v) return bad(v.error);
      if (v.value.creator_slug) {
        const { data } = await db.from('bt_creator_roster').select('slug').eq('slug', v.value.creator_slug).maybeSingle();
        if (!data) return bad('invalid');
      }
      return save('bt_scripts', v.value);
    }
    case 'entry-save': {
      const v = cleanEntryInput(body);
      return v ? save('bt_script_entries', v) : bad('entry');
    }
    case 'script-active':
    case 'entry-active': {
      if (!id || typeof body.active !== 'boolean') return bad('Invalid request');
      return save(body.action === 'script-active' ? 'bt_scripts' : 'bt_script_entries', { active: body.active });
    }
    default:
      return bad('Unknown action');
  }
}
