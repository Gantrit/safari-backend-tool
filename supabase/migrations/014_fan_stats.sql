-- 014: Fan-Übersicht schnell machen (27.12.2026). Nur additiv: eine neue Tabelle, keine Tracker-Tabellen, keine Daten gelöscht.
-- Vorher rechnete die View bt_fan_summary bei jeder Abfrage alle Abos und Zahlungen durch (2,7–5 s pro Aufruf).
-- Jetzt hält bt_fan_stats eine fertige Zeile pro Fan. Trigger auf bt_transactions und bt_subscriptions rechnen nur die
-- betroffenen Fans neu, in derselben Transaktion wie die Änderung. bt_fan_summary behält Spalten und Bedeutung.
begin;

-- Während der Erstbefüllung keine Schreibzugriffe, damit nichts verloren geht (Lesen bleibt möglich).
lock table bt_transactions, bt_subscriptions in share row exclusive mode;

create table if not exists bt_fan_stats (
  om_account_id       bigint not null,
  fan_id              text not null,
  total               numeric not null default 0,
  sales               numeric not null default 0,
  tips                numeric not null default 0,
  sales_count         bigint not null default 0,
  last_tx_at          timestamptz,
  last_sale_at        timestamptz,
  first_purchase_at   timestamptz,
  first_sub_at        timestamptz,
  last_sub_at         timestamptz,
  expires_at          timestamptz,
  last_sub_type       text,
  last_sub_action     text,
  last_sub_price      numeric,
  spent               numeric not null default 0,
  last_purchase_at    timestamptz,
  last_join_at        timestamptz,
  first_sub_is_return boolean,
  primary key (om_account_id, fan_id)
);
create index if not exists bt_fan_stats_spent_idx on bt_fan_stats (spent desc);
create index if not exists bt_fan_stats_acc_spent_idx on bt_fan_stats (om_account_id, spent desc);

alter table bt_fan_stats enable row level security;
drop policy if exists bt_fan_stats_read on bt_fan_stats;
create policy bt_fan_stats_read on bt_fan_stats for select to authenticated using ((select bt_is_team_member()));
revoke all on bt_fan_stats from anon, authenticated;
grant select on bt_fan_stats to authenticated;
grant all privileges on bt_fan_stats to service_role;

-- Rechnet genau die übergebenen Fans neu (Paare gleicher Position). Fans ohne Zahlung und ohne Abo fallen heraus.
create or replace function bt_refresh_fan_stats(p_accounts bigint[], p_fans text[]) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare acc bigint;
begin
  -- Pro Creator nacheinander, sonst könnten zwei gleichzeitige Abgleiche desselben Fans einen alten Stand speichern.
  for acc in select distinct a from unnest(p_accounts) a where a is not null order by a loop
    perform pg_advisory_xact_lock(hashtextextended('bt_fan_stats:' || acc, 0));
  end loop;

  delete from bt_fan_stats f using unnest(p_accounts, p_fans) k(a, fan)
  where f.om_account_id = k.a and f.fan_id = k.fan
    and not exists (select 1 from bt_transactions t where t.om_account_id = k.a and t.fan_id = k.fan)
    and not exists (select 1 from bt_subscriptions s where s.om_account_id = k.a and s.fan_id = k.fan and s.action is distinct from 'webhook');

  insert into bt_fan_stats as f (om_account_id, fan_id, total, sales, tips, sales_count, last_tx_at, last_sale_at, first_purchase_at,
    first_sub_at, last_sub_at, expires_at, last_sub_type, last_sub_action, last_sub_price, spent, last_purchase_at, last_join_at, first_sub_is_return)
  select k.a, k.fan, coalesce(s.total, 0), coalesce(s.sales, 0), coalesce(s.tips, 0), s.sales_count, s.last_tx_at, s.last_sale_at, s.first_purchase_at,
    o.subscribed_at, b.subscribed_at, b.expires_at, b.type, b.action, b.price_gross, coalesce(s.sales, 0) + coalesce(s.tips, 0), s.last_purchase_at,
    j.last_join_at, o.action = 'return'
  from (select distinct a, fan from unnest(p_accounts, p_fans) u(a, fan) where a is not null and fan is not null) k
  cross join lateral (
    select count(*) n, sum(t.amount) total,
      sum(t.amount) filter (where t.type ~* '^(payment for|post purchase|live stream)') sales,
      sum(t.amount) filter (where t.type ~* '^tip') tips,
      count(*) filter (where t.type ~* '^(payment for|post purchase|live stream)') sales_count,
      max(t.occurred_at) last_tx_at,
      max(t.occurred_at) filter (where t.type ~* '^(payment for|post purchase|live stream)') last_sale_at,
      min(t.occurred_at) filter (where t.type ~* '^(payment for|post purchase|live stream|tip)') first_purchase_at,
      max(t.occurred_at) filter (where t.type ~* '^(payment for|post purchase|live stream|tip)') last_purchase_at
    from bt_transactions t where t.om_account_id = k.a and t.fan_id = k.fan) s
  left join lateral (select x.subscribed_at, x.expires_at, x.type, x.action, x.price_gross from bt_subscriptions x
    where x.om_account_id = k.a and x.fan_id = k.fan and x.action is distinct from 'webhook' order by x.subscribed_at desc limit 1) b on true
  left join lateral (select x.subscribed_at, x.action from bt_subscriptions x
    where x.om_account_id = k.a and x.fan_id = k.fan and x.action is distinct from 'webhook' order by x.subscribed_at limit 1) o on true
  left join lateral (select max(x.subscribed_at) last_join_at from bt_subscriptions x
    where x.om_account_id = k.a and x.fan_id = k.fan and x.action in ('subscribe', 'return')) j on true
  where s.n > 0 or b.subscribed_at is not null
  on conflict (om_account_id, fan_id) do update set
    total = excluded.total, sales = excluded.sales, tips = excluded.tips, sales_count = excluded.sales_count, last_tx_at = excluded.last_tx_at,
    last_sale_at = excluded.last_sale_at, first_purchase_at = excluded.first_purchase_at, first_sub_at = excluded.first_sub_at,
    last_sub_at = excluded.last_sub_at, expires_at = excluded.expires_at, last_sub_type = excluded.last_sub_type,
    last_sub_action = excluded.last_sub_action, last_sub_price = excluded.last_sub_price, spent = excluded.spent,
    last_purchase_at = excluded.last_purchase_at, last_join_at = excluded.last_join_at, first_sub_is_return = excluded.first_sub_is_return
  where f is distinct from excluded;
end $$;

-- Einfügen und Löschen: alle betroffenen Fans.
create or replace function bt_fan_stats_changed() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare accs bigint[]; fans text[];
begin
  select array_agg(om_account_id), array_agg(fan_id) into accs, fans
  from (select distinct om_account_id, fan_id from changed where fan_id is not null) c;
  if accs is not null then perform bt_refresh_fan_stats(accs, fans); end if;
  return null;
end $$;

-- Ändern: nur Fans, bei denen sich außer synced_at etwas geändert hat (der Abgleich schreibt meist dieselben Werte noch einmal).
create or replace function bt_fan_stats_updated() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare accs bigint[]; fans text[];
begin
  select array_agg(om_account_id), array_agg(fan_id) into accs, fans from (
    select om_account_id, fan_id from (
      (select to_jsonb(n) - 'synced_at' v, n.om_account_id, n.fan_id from changed n except select to_jsonb(o) - 'synced_at', o.om_account_id, o.fan_id from changed_old o)
      union all
      (select to_jsonb(o) - 'synced_at', o.om_account_id, o.fan_id from changed_old o except select to_jsonb(n) - 'synced_at', n.om_account_id, n.fan_id from changed n)
    ) d where fan_id is not null group by 1, 2) c;
  if accs is not null then perform bt_refresh_fan_stats(accs, fans); end if;
  return null;
end $$;

revoke all on function bt_refresh_fan_stats(bigint[], text[]), bt_fan_stats_changed(), bt_fan_stats_updated() from public, anon, authenticated;
grant execute on function bt_refresh_fan_stats(bigint[], text[]) to service_role;

-- Erstbefüllung mit der bisherigen View, danach zeigt die View auf die fertige Tabelle.
insert into bt_fan_stats (om_account_id, fan_id, total, sales, tips, sales_count, last_tx_at, last_sale_at, first_purchase_at, first_sub_at,
  last_sub_at, expires_at, last_sub_type, last_sub_action, last_sub_price, spent, last_purchase_at, last_join_at, first_sub_is_return)
select om_account_id, fan_id, total, sales, tips, sales_count, last_tx_at, last_sale_at, first_purchase_at, first_sub_at,
  last_sub_at, expires_at, last_sub_type, last_sub_action, last_sub_price, spent, last_purchase_at, last_join_at, first_sub_is_return
from bt_fan_summary
on conflict do nothing;

create or replace view bt_fan_summary with (security_invoker = true) as
select om_account_id, fan_id, total, sales, tips, sales_count, last_tx_at, last_sale_at, first_purchase_at, first_sub_at,
  last_sub_at, expires_at, last_sub_type, last_sub_action, last_sub_price, spent, last_purchase_at, last_join_at, first_sub_is_return
from bt_fan_stats;

do $$
declare t text;
begin
  foreach t in array array['bt_transactions', 'bt_subscriptions'] loop
    execute format('drop trigger if exists bt_fan_stats_ins on %I', t);
    execute format('drop trigger if exists bt_fan_stats_del on %I', t);
    execute format('drop trigger if exists bt_fan_stats_upd on %I', t);
    execute format('create trigger bt_fan_stats_ins after insert on %I referencing new table as changed for each statement execute function bt_fan_stats_changed()', t);
    execute format('create trigger bt_fan_stats_del after delete on %I referencing old table as changed for each statement execute function bt_fan_stats_changed()', t);
    execute format('create trigger bt_fan_stats_upd after update on %I referencing new table as changed old table as changed_old for each statement execute function bt_fan_stats_updated()', t);
  end loop;
end $$;

-- Team-Prüfung einmal pro Abfrage statt einmal pro Zeile; gleiche Rechte wie vorher.
do $$
declare p record;
begin
  for p in select tablename, policyname from pg_policies
    where schemaname = 'public' and tablename like 'bt\_%' and qual = 'bt_is_team_member()' loop
    execute format('alter policy %I on public.%I using ((select bt_is_team_member()))', p.policyname, p.tablename);
  end loop;
end $$;

commit;

analyze bt_fan_stats;
