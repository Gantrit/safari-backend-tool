import { NextResponse } from 'next/server';
import { guard, readJson } from '@/lib/api-guard';
import { createAdminClient } from '@/lib/supabase/server';
import { cleanReportInput, suggestNet } from '@/lib/shift-reports';
import { dayKey, requestTime } from '@/lib/data';

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{1,40}$/i.test(v);
type Db = ReturnType<typeof createAdminClient>;

/** Ändern und löschen darf, wer den Report geschrieben hat, und jeder Admin. */
async function editable(db: Db, id: string, member: { email: string; role: string }) {
  const { data } = await db.from('bt_shift_reports').select('id, created_by').eq('id', id).maybeSingle();
  if (!data) return { res: bad('Not found', 404) };
  if (data.created_by !== member.email && member.role !== 'admin') return { res: bad('No access', 403) };
  return { report: data as { id: string; created_by: string } };
}

export async function POST(request: Request) {
  const g = await guard(['shiftreports']);
  if (g.res) return g.res;
  const { member } = g;
  const body = await readJson(request);
  if (!body) return bad('Invalid request');
  const clean = cleanReportInput(body, dayKey(requestTime()));
  if (!clean.ok) return NextResponse.json({ error: 'Invalid field', field: clean.error }, { status: 400 });
  const v = { ...clean.value, net: clean.value.net ?? suggestNet(clean.value.gross!) };
  const db = createAdminClient();
  const { data: creator } = await db.from('bt_creator_roster').select('slug').eq('slug', v.creator_slug).maybeSingle();
  if (!creator) return NextResponse.json({ error: 'Unknown creator', field: 'creator_slug' }, { status: 404 });
  const now = new Date(requestTime()).toISOString();

  let author = member.email;
  if (body.id != null) {
    if (!isId(body.id)) return bad('Invalid request');
    const e = await editable(db, body.id, member);
    if (e.res) return e.res;
    author = e.report.created_by;
  }
  const { data: same } = await db.from('bt_shift_reports').select('id').eq('day', v.day).eq('shift', v.shift).eq('creator_slug', v.creator_slug).eq('created_by', author).maybeSingle();
  if (same && same.id !== body.id) return NextResponse.json({ error: 'exists', code: 'exists' }, { status: 409 });
  const { error } = body.id != null
    ? await db.from('bt_shift_reports').update({ ...v, updated_by: member.email, updated_at: now }).eq('id', body.id as string)
    : await db.from('bt_shift_reports').insert({ ...v, created_by: author, created_at: now, updated_by: author, updated_at: now });
  if (error) return error.code === '23505' ? NextResponse.json({ error: 'exists', code: 'exists' }, { status: 409 }) : bad(error.message, 500);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const g = await guard(['shiftreports']);
  if (g.res) return g.res;
  const id = new URL(request.url).searchParams.get('id');
  if (!isId(id)) return bad('id is required');
  const db = createAdminClient();
  const e = await editable(db, id, g.member);
  if (e.res) return e.res;
  const { error } = await db.from('bt_shift_reports').delete().eq('id', id);
  if (error) return bad(error.message, 500);
  return NextResponse.json({ ok: true });
}
