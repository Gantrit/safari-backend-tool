import { NextResponse } from 'next/server';
import { guard, readJson } from '@/lib/api-guard';
import { createAdminClient } from '@/lib/supabase/server';

// Eigene Notizen zu einem Fan (Creator-Tab). Speichert als source = 'manual' in bt_fan_notes.
export async function POST(request: Request) {
  const g = await guard(['creators', 'notes']);
  if (g.res) return g.res;
  const body = await readJson(request);
  const account = Number(body?.account);
  const fan = typeof body?.fan === 'string' ? body.fan : '';
  const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 4000) : '';
  const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 80) : '';
  if (!Number.isInteger(account) || account <= 0 || !/^\d{1,19}$/.test(fan)) return NextResponse.json({ error: 'account and fan are required' }, { status: 400 });
  if (!text) return NextResponse.json({ error: 'Note is empty', code: 'empty' }, { status: 400 });
  const db = createAdminClient();
  const { data: creator } = await db.from('bt_creators').select('om_account_id').eq('om_account_id', account).maybeSingle();
  if (!creator) return NextResponse.json({ error: 'Unknown creator' }, { status: 404 });
  const now = new Date().toISOString();
  const { data, error } = await db.from('bt_fan_notes').insert({
    om_account_id: account, fan_id: fan, source: 'manual', title: title || null, note: text, pinned: body?.pinned === true,
    created_by: g.member.email, created_at: now, updated_at: now, collected_at: now,
  }).select('id').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, id: data.id });
}

// Löschen nur eigener Notizen (Admin: alle eigenen Team-Notizen). OM- und KI-Notizen bleiben.
export async function DELETE(request: Request) {
  const g = await guard(['creators', 'notes']);
  if (g.res) return g.res;
  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{1,40}$/i.test(id)) return NextResponse.json({ error: 'id is required' }, { status: 400 });
  const db = createAdminClient();
  const { data: note } = await db.from('bt_fan_notes').select('id, source, created_by').eq('id', id).maybeSingle();
  if (!note || note.source !== 'manual') return NextResponse.json({ error: 'Note not found' }, { status: 404 });
  if (g.member.role !== 'admin' && note.created_by !== g.member.email) return NextResponse.json({ error: 'Only the author can delete this note' }, { status: 403 });
  const { error } = await db.from('bt_fan_notes').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
