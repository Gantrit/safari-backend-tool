-- 005: Insights, Alarme, Mass Messages, Fan-Priorität, Notes-Check
-- Rein additiv: neue bt_-Tabellen und -Views, zwei neue Spalten in bt_welcome_status. Keine Tracker-Tabelle betroffen,
-- nichts wird gelöscht. Schreiben nur per Service Role, Team liest per RLS.

begin;

-- Einstellungen (Zielwerte für Insights/Alarme, Notes-Vorlage). Schreiben nur Admins über Server-Aktionen (Service Role).
create table if not exists bt_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- Fortschritt von Hintergrundarbeiten (z. B. Nachladen der Historie pro Creator).
create table if not exists bt_sync_state (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- Mass Messages und Priority-Mass-Message-Kampagnen mit den Zahlen von OnlyMonsters (letzter Stand).
create table if not exists bt_mass_messages (
  om_account_id   bigint not null references bt_creators(om_account_id) on delete cascade,
  kind            text not null check (kind in ('mass', 'priority')),
  id              text not null,
  name            text,
  text            text,
  price_gross     numeric,
  status          text,
  created_at      timestamptz,
  created_by_id   text,
  targeted        integer,
  sent            integer,
  viewed          integer,
  replied         integer,
  purchased       integer,
  purchased_gross numeric,
  synced_at       timestamptz not null default now(),
  primary key (om_account_id, kind, id)
);
create index if not exists bt_mass_messages_time_idx on bt_mass_messages (created_at desc);

-- Letzter Stand eines Chats: wann schrieb der Fan, wann wir, wann ging der letzte PPV raus.
-- Quelle: Webhook chat.message (live) und Chat-Abrufe beim Welcome-Check.
create table if not exists bt_chat_state (
  om_account_id    bigint not null references bt_creators(om_account_id) on delete cascade,
  fan_id           text not null,
  last_fan_msg_at  timestamptz,
  last_our_msg_at  timestamptz,
  last_ppv_sent_at timestamptz,
  last_ppv_price   numeric,
  updated_at       timestamptz not null default now(),
  primary key (om_account_id, fan_id)
);
create index if not exists bt_chat_state_fan_idx on bt_chat_state (last_fan_msg_at desc);

-- Ergebnis der Notes-Prüfung je Fan (welche Felder der Vorlage ausgefüllt sind).
create table if not exists bt_fan_notes_check (
  om_account_id bigint not null references bt_creators(om_account_id) on delete cascade,
  fan_id        text not null,
  filled        text[] not null default '{}',
  missing       text[] not null default '{}',
  note_count    integer not null default 0,
  checked_at    timestamptz not null default now(),
  primary key (om_account_id, fan_id)
);

-- Welcome: wie viele Nachrichten nach der Welcome-Message kamen (Follow-ups) und wann der Fan zuletzt schrieb.
alter table bt_welcome_status add column if not exists followups      integer;
alter table bt_welcome_status add column if not exists last_fan_msg_at timestamptz;

create index if not exists bt_transactions_fan_idx on bt_transactions (om_account_id, fan_id);
create index if not exists bt_subscriptions_fan_idx on bt_subscriptions (om_account_id, fan_id);

-- Fan-Übersicht: Ausgaben (gesamt, PPV/Posts, Trinkgeld), letzte Käufe, erstes/letztes Abo.
-- security_invoker: es gelten die RLS-Regeln der Basistabellen (nur Team liest).
create or replace view bt_fan_summary with (security_invoker = true) as
with spend as (
  select om_account_id, fan_id,
    sum(amount) as total,
    sum(amount) filter (where type ~* '^(payment for|post purchase|live stream)') as sales,
    sum(amount) filter (where type ~* '^tip') as tips,
    count(*) filter (where type ~* '^(payment for|post purchase|live stream)') as sales_count,
    max(occurred_at) as last_tx_at,
    max(occurred_at) filter (where type ~* '^(payment for|post purchase|live stream)') as last_sale_at,
    min(occurred_at) filter (where type ~* '^(payment for|post purchase|live stream|tip)') as first_purchase_at
  from bt_transactions
  where fan_id is not null
  group by om_account_id, fan_id
), subs as (
  select distinct on (om_account_id, fan_id) om_account_id, fan_id,
    subscribed_at as last_sub_at, expires_at, type as last_sub_type, action as last_sub_action, price_gross as last_sub_price
  from bt_subscriptions
  where action is distinct from 'webhook'
  order by om_account_id, fan_id, subscribed_at desc
), first_subs as (
  select om_account_id, fan_id, min(subscribed_at) as first_sub_at
  from bt_subscriptions
  where action is distinct from 'webhook'
  group by om_account_id, fan_id
)
select coalesce(s.om_account_id, b.om_account_id) as om_account_id,
  coalesce(s.fan_id, b.fan_id) as fan_id,
  coalesce(s.total, 0) as total, coalesce(s.sales, 0) as sales, coalesce(s.tips, 0) as tips,
  coalesce(s.sales_count, 0) as sales_count,
  s.last_tx_at, s.last_sale_at, s.first_purchase_at,
  f.first_sub_at, b.last_sub_at, b.expires_at, b.last_sub_type, b.last_sub_action, b.last_sub_price,
  coalesce(s.sales, 0) + coalesce(s.tips, 0) as spent
from spend s
full join subs b on b.om_account_id = s.om_account_id and b.fan_id = s.fan_id
left join first_subs f on f.om_account_id = coalesce(s.om_account_id, b.om_account_id) and f.fan_id = coalesce(s.fan_id, b.fan_id);

alter table bt_settings        enable row level security;
alter table bt_sync_state      enable row level security;
alter table bt_mass_messages   enable row level security;
alter table bt_chat_state      enable row level security;
alter table bt_fan_notes_check enable row level security;

create policy bt_settings_read        on bt_settings        for select to authenticated using (bt_is_team_member());
create policy bt_sync_state_read      on bt_sync_state      for select to authenticated using (bt_is_team_member());
create policy bt_mass_messages_read   on bt_mass_messages   for select to authenticated using (bt_is_team_member());
create policy bt_chat_state_read      on bt_chat_state      for select to authenticated using (bt_is_team_member());
create policy bt_fan_notes_check_read on bt_fan_notes_check for select to authenticated using (bt_is_team_member());

grant select on bt_settings, bt_sync_state, bt_mass_messages, bt_chat_state, bt_fan_notes_check, bt_fan_summary to authenticated;
grant all privileges on bt_settings, bt_sync_state, bt_mass_messages, bt_chat_state, bt_fan_notes_check to service_role;
grant select on bt_fan_summary to service_role;

commit;
