import { NextResponse } from 'next/server';
import { guard, readJson } from '@/lib/api-guard';
import { createAdminClient } from '@/lib/supabase/server';
import { cleanItemInput, isSection, type ChecklistItem } from '@/lib/checklists';
import { shiftAt } from '@/lib/shift-reports';
import { isDay } from '@/lib/mass-plan';
import { requestTime } from '@/lib/data';

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{1,40}$/i.test(v);

// Checklisten: Haken setzen/entfernen (jede Person für sich, Manager-Liste nur Admin) und Punkte pflegen (nur Admin).
export async function POST(request: Request) {
  const g = await guard(['checklists']);
  if (g.res) return g.res;
  const { member } = g;
  const isAdmin = member.role === 'admin';
  const body = await readJson(request);
  if (!body) return bad('Invalid request');
  const db = createAdminClient();
  const now = new Date(requestTime()).toISOString();

  switch (body.action) {
    case 'mark': {
      if (!isId(body.item) || !isSection(body.section) || !isDay(body.day)) return bad('Invalid request');
      const subject = typeof body.subject === 'string' ? body.subject : '';
      if (!/^\d{0,19}$/.test(subject)) return bad('Invalid request');
      if (body.day > shiftAt(requestTime()).day) return bad('This day has not started yet');
      const { data } = await db.from('bt_checklist_items').select('id, audience, sections, title, per_chatter, active').eq('id', body.item).maybeSingle();
      const item = data as ChecklistItem | null;
      if (!item) return bad('Not found', 404);
      if (item.audience === 'manager' && !isAdmin) return bad('No access', 403);
      const key = { day: body.day, owner: item.audience === 'manager' ? '' : member.email, item_id: item.id, section: body.section, subject };
      if (body.done === true) {
        if (!item.active || !item.sections.includes(body.section) || item.per_chatter !== (subject !== '')) return bad('This item is no longer on the list', 409);
        const { error } = await db.from('bt_checklist_marks').upsert({ ...key, title: item.title, done_by: member.email, done_at: now }, { onConflict: 'day,owner,item_id,section,subject' });
        if (error) return bad(error.message, 500);
      } else {
        const { error } = await db.from('bt_checklist_marks').delete()
          .eq('day', key.day).eq('owner', key.owner).eq('item_id', key.item_id).eq('section', key.section).eq('subject', key.subject);
        if (error) return bad(error.message, 500);
      }
      return NextResponse.json({ ok: true });
    }
    case 'item-save': {
      if (!isAdmin) return bad('Only an admin can edit the list', 403);
      const v = cleanItemInput(body);
      if (!v) return bad('invalid');
      if (body.id != null && !isId(body.id)) return bad('Invalid request');
      const row = { ...v, updated_by: member.email, updated_at: now };
      const { error } = body.id
        ? await db.from('bt_checklist_items').update(row).eq('id', body.id as string)
        : await db.from('bt_checklist_items').insert({ ...row, active: true });
      if (error) return bad(error.message, 500);
      return NextResponse.json({ ok: true });
    }
    case 'item-active': {
      if (!isAdmin) return bad('Only an admin can edit the list', 403);
      if (!isId(body.id) || typeof body.active !== 'boolean') return bad('Invalid request');
      const { error } = await db.from('bt_checklist_items').update({ active: body.active, updated_by: member.email, updated_at: now }).eq('id', body.id);
      if (error) return bad(error.message, 500);
      return NextResponse.json({ ok: true });
    }
    default:
      return bad('Unknown action');
  }
}
