-- 015: Creator, die in OnlyMonsters neu verbunden wurden (27.12.2026).
-- OnlyMonsters vergibt beim erneuten Verbinden eine neue Account-ID, der OnlyFans-Account (platform, platform_account_id) bleibt gleich.
-- bt_rekey_creator hängt den Creator samt allen Daten auf die neue ID um. Es wird nichts gelöscht oder zusammengeführt;
-- rückgängig mit vertauschten IDs: select bt_rekey_creator(<neu>, <alt>).
-- Betrifft nur bt_-Tabellen. Die Fremdschlüssel bekommen zusätzlich ON UPDATE CASCADE, sonst bleiben sie gleich.
begin;

do $$
declare c record;
begin
  for c in select conrelid::regclass as tbl, conname from pg_constraint
    where contype = 'f' and confrelid = 'public.bt_creators'::regclass and confupdtype <> 'c' loop
    execute format('alter table %s drop constraint %I, add constraint %I foreign key (om_account_id) references public.bt_creators(om_account_id) on update cascade on delete cascade',
      c.tbl, c.conname, c.conname);
  end loop;
end $$;

-- PostgREST übernimmt statement_timeout aus der Funktion; mit den üblichen 8 s bräche ein großer Creator ab.
create or replace function bt_rekey_creator(p_old bigint, p_new bigint) returns void
language plpgsql security definer set search_path = public, pg_temp set statement_timeout = '120s' as $$
begin
  if p_old = p_new then return; end if;
  -- Gibt es die neue ID schon, bricht der Primärschlüssel hier ab: zwei Datensätze werden nie still zusammengeführt.
  -- Abos, Zahlungen, Chats, Notizen usw. folgen per ON UPDATE CASCADE, bt_fan_stats über die Trigger aus Migration 014.
  update bt_creators set om_account_id = p_new where om_account_id = p_old;
  if not found then raise exception 'Creator % nicht gefunden', p_old; end if;

  -- Verweise ohne Fremdschlüssel.
  update bt_creator_roster set om_account_ids = array_replace(om_account_ids, p_old, p_new) where p_old = any(om_account_ids);
  update bt_mm_plan set om_account_id = p_new where om_account_id = p_old;
  update bt_sync_state set key = split_part(key, ':', 1) || ':' || p_new where key in ('history:' || p_old, 'active_fans:' || p_old);

  -- Protokoll, damit jede Umstellung nachvollziehbar und umkehrbar bleibt.
  insert into bt_sync_state (key, value, updated_at)
  values ('rekey:' || p_old || ':' || p_new, jsonb_build_object('from', p_old, 'to', p_new, 'at', now()), now())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
end $$;

revoke all on function bt_rekey_creator(bigint, bigint) from public, anon, authenticated;
grant execute on function bt_rekey_creator(bigint, bigint) to service_role;

commit;
