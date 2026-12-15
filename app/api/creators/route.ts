import { NextResponse } from 'next/server';
import { guard, readJson } from '@/lib/api-guard';
import { createAdminClient } from '@/lib/supabase/server';
import { accountConflicts, cleanRosterInput } from '@/lib/creators';
import { loadAllAccounts, loadRoster } from '@/lib/roster';

// Creator anlegen oder bearbeiten (nur Admin). Creator werden nie gelöscht, nur auf inaktiv gesetzt (Daten bleiben).
export async function POST(request: Request) {
  const g = await guard([], true);
  if (g.res) return g.res;
  const body = await readJson(request);
  if (!body) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const db = createAdminClient();
  const [accounts, roster] = await Promise.all([loadAllAccounts(db), loadRoster(db, { all: true })]);
  const input = cleanRosterInput(body, accounts.map(a => a.om_account_id));
  if (!input.ok) return NextResponse.json({ error: 'Name is required', code: input.error }, { status: 400 });
  const v = input.value;
  const exists = roster.some(c => c.slug === v.slug);
  if (body.create === true && exists) return NextResponse.json({ error: 'A creator with this name already exists', code: 'exists' }, { status: 409 });
  if (body.create !== true && !exists) return NextResponse.json({ error: 'Creator not found' }, { status: 404 });
  const clash = accountConflicts(roster, v.slug, v.om_account_ids);
  if (clash.length) return NextResponse.json({ error: `Account already belongs to ${clash.join(', ')}`, code: 'account_taken' }, { status: 409 });
  const { error } = await db.from('bt_creator_roster').upsert({ ...v, updated_by: g.member.email, updated_at: new Date().toISOString() }, { onConflict: 'slug' });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, slug: v.slug });
}
