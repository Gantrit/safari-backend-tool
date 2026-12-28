import { NextResponse } from 'next/server';
import { guard, readJson } from '@/lib/api-guard';
import { createAdminClient } from '@/lib/supabase/server';
import { addDays, cleanSlotInput, isDay, isSlotStatus, mondayOf, nextWeekStatus, WEEK_STATUSES, weekDays, type WeekStatus } from '@/lib/mass-plan';

type Db = ReturnType<typeof createAdminClient>;
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

async function creatorExists(db: Db, slug: unknown) {
  if (typeof slug !== 'string' || !/^[a-z0-9-]{1,40}$/.test(slug)) return null;
  const { data } = await db.from('bt_creator_roster').select('slug, om_account_ids').eq('slug', slug).maybeSingle();
  return data as { slug: string; om_account_ids: number[] } | null;
}

// Ein Plan, der schon freigegeben ist, wird bei Änderungen wieder „Entwurf“ (Tan soll die neue Version sehen).
async function touchWeek(db: Db, slug: string, day: string, by: string) {
  const monday = mondayOf(day);
  const { data } = await db.from('bt_mm_week').select('status').eq('creator_slug', slug).eq('week_start', monday).maybeSingle();
  if (data?.status === 'approved') {
    await db.from('bt_mm_week').update({ status: 'draft', comment: `Changed after approval by ${by}`, updated_at: new Date().toISOString() })
      .eq('creator_slug', slug).eq('week_start', monday);
  }
}

// Mass-Message-Plan: Slot speichern/löschen, Status, Verknüpfung mit OM, Import, Woche kopieren, Freigabe.
export async function POST(request: Request) {
  const g = await guard(['massplan']);
  if (g.res) return g.res;
  const { member } = g;
  const body = await readJson(request);
  if (!body) return bad('Invalid request');
  const db = createAdminClient();
  const now = new Date().toISOString();

  switch (body.action) {
    case 'save': {
      const creator = await creatorExists(db, body.creator);
      if (!creator) return bad('Unknown creator', 404);
      const v = cleanSlotInput(body);
      if (!v) return bad('Day and number are required');
      const { data: existing } = await db.from('bt_mm_plan').select('id').eq('creator_slug', creator.slug).eq('day', v.day).eq('slot', v.slot).maybeSingle();
      const row = { ...v, creator_slug: creator.slug, updated_by: member.email, updated_at: now };
      const { error } = existing
        ? await db.from('bt_mm_plan').update(row).eq('id', existing.id)
        : await db.from('bt_mm_plan').insert({ ...row, created_by: member.email, created_at: now });
      if (error) return bad(error.message, 500);
      await touchWeek(db, creator.slug, v.day, member.email);
      return NextResponse.json({ ok: true });
    }
    case 'delete':
    case 'status':
    case 'link': {
      const id = typeof body.id === 'string' && /^[0-9a-f-]{1,40}$/i.test(body.id) ? body.id : null;
      if (!id) return bad('id is required');
      const { data: slot } = await db.from('bt_mm_plan').select('id, creator_slug, day').eq('id', id).maybeSingle();
      if (!slot) return bad('Not found', 404);
      let error: { message: string } | null = null;
      if (body.action === 'delete') ({ error } = await db.from('bt_mm_plan').delete().eq('id', id));
      else if (body.action === 'status') {
        if (!isSlotStatus(body.status)) return bad('Invalid status');
        ({ error } = await db.from('bt_mm_plan').update({ status: body.status, updated_by: member.email, updated_at: now }).eq('id', id));
      } else {
        const acc = body.om_account_id == null ? null : Number(body.om_account_id);
        const mass = typeof body.om_mass_id === 'string' && body.om_mass_id.length <= 64 ? body.om_mass_id : null;
        if ((acc === null) !== (mass === null) || (acc !== null && !Number.isInteger(acc))) return bad('Invalid link');
        ({ error } = await db.from('bt_mm_plan').update({ om_account_id: acc, om_mass_id: mass, ...(mass ? { status: 'sent' } : {}), updated_by: member.email, updated_at: now }).eq('id', id));
      }
      if (error) return bad(error.message, 500);
      if (body.action === 'delete') await touchWeek(db, slot.creator_slug, String(slot.day), member.email);
      return NextResponse.json({ ok: true });
    }
    case 'import':
    case 'copy': {
      const creator = await creatorExists(db, body.creator);
      if (!creator) return bad('Unknown creator', 404);
      if (!isDay(body.monday)) return bad('Week is required');
      const monday = mondayOf(body.monday);
      const days = new Set(weekDays(monday));
      const replace = body.mode === 'replace';
      let incoming: ReturnType<typeof cleanSlotInput>[];
      if (body.action === 'import') {
        if (!Array.isArray(body.rows) || body.rows.length > 60) return bad('1 to 60 rows');
        incoming = body.rows.map(r => (r && typeof r === 'object' ? cleanSlotInput(r as Record<string, unknown>) : null));
      } else {
        // Vorwoche kopieren: Texte und Instructions als Vorlage, Status zurück auf „geplant“, keine OM-Verknüpfung.
        const prev = addDays(monday, -7);
        const { data, error } = await db.from('bt_mm_plan').select('day, slot, kind, text, instruction, duration, time_of_day, price')
          .eq('creator_slug', creator.slug).gte('day', prev).lte('day', addDays(prev, 6));
        if (error) return bad(error.message, 500);
        incoming = (data ?? []).map(r => cleanSlotInput({ ...r, day: addDays(String(r.day), 7), status: 'planned' }));
      }
      const rows = incoming.filter((r): r is NonNullable<typeof r> => !!r && days.has(r.day));
      if (!rows.length) return bad(body.action === 'copy' ? 'The week before has no plan' : 'No rows for this week', 422);
      const { data: current, error: readError } = await db.from('bt_mm_plan').select('id, day, slot').eq('creator_slug', creator.slug).gte('day', monday).lte('day', addDays(monday, 6));
      if (readError) return bad(readError.message, 500);
      const taken = new Map((current ?? []).map(r => [`${r.day}|${r.slot}`, r.id as string]));
      let saved = 0, kept = 0;
      for (const r of rows) {
        const id = taken.get(`${r.day}|${r.slot}`);
        if (id && !replace) { kept++; continue; }
        const row = { ...r, status: 'planned', om_account_id: null, om_mass_id: null, creator_slug: creator.slug, updated_by: member.email, updated_at: now };
        const { data: stored, error } = id
          ? await db.from('bt_mm_plan').update(row).eq('id', id).select('id').single()
          : await db.from('bt_mm_plan').insert({ ...row, created_by: member.email, created_at: now }).select('id').single();
        if (error) return bad(error.message, 500);
        // Steht derselbe Platz zweimal in der Einfügung, trifft die zweite Zeile jetzt diesen Eintrag statt am Schlüssel zu scheitern.
        taken.set(`${r.day}|${r.slot}`, stored.id as string);
        saved++;
      }
      await touchWeek(db, creator.slug, monday, member.email);
      return NextResponse.json({ ok: true, saved, kept });
    }
    case 'week': {
      const creator = await creatorExists(db, body.creator);
      if (!creator) return bad('Unknown creator', 404);
      if (!isDay(body.monday)) return bad('Week is required');
      const monday = mondayOf(body.monday);
      const { data } = await db.from('bt_mm_week').select('status').eq('creator_slug', creator.slug).eq('week_start', monday).maybeSingle();
      const current: WeekStatus = WEEK_STATUSES.includes(data?.status as WeekStatus) ? data!.status as WeekStatus : 'draft';
      const next = nextWeekStatus(current, String(body.op), member.role === 'admin');
      if (!next) return bad(member.role === 'admin' ? 'Not possible in this state' : 'Only an admin can approve', 403);
      const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 1000) : '';
      const patch = {
        creator_slug: creator.slug, week_start: monday, status: next, updated_at: now,
        ...(next === 'submitted' ? { submitted_by: member.email, submitted_at: now } : {}),
        ...(next === 'approved' || next === 'changes' ? { reviewed_by: member.email, reviewed_at: now } : {}),
        comment: next === 'changes' ? (comment || null) : next === 'approved' ? null : (comment || null),
      };
      const { error } = await db.from('bt_mm_week').upsert(patch, { onConflict: 'creator_slug,week_start' });
      if (error) return bad(error.message, 500);
      return NextResponse.json({ ok: true, status: next });
    }
    default:
      return bad('Unknown action');
  }
}
