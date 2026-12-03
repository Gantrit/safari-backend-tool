-- 001: Grundschema für das Safari Backend-Tool (MVP)
-- Läuft im Supabase-Projekt des Social Trackers mit (Free-Plan: nur 2 aktive Projekte).
-- Alle Namen tragen das Präfix bt_, damit nichts mit den Tracker-Tabellen kollidiert.
-- Die Migration ist rein additiv und ändert keine bestehende Tracker-Tabelle.
-- Ausführen im SQL Editor dieses Projekts.
-- Alle Daten kommen aus OnlyMonsters und werden nur serverseitig (Service Role) geschrieben.
-- Team-Mitglieder (Admin, Chatter) dürfen lesen.

begin;

-- ------------------------------------------------------------
-- Team und Rollen
-- ------------------------------------------------------------
create table if not exists bt_team_members (
  email      text primary key check (email = lower(email)),
  name       text,
  role       text not null check (role in ('admin', 'chatter')),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function bt_is_team_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from bt_team_members
    where email = lower(coalesce(auth.jwt() ->> 'email', '')) and active
  );
$$;

create or replace function bt_is_team_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from bt_team_members
    where email = lower(coalesce(auth.jwt() ->> 'email', '')) and active and role = 'admin'
  );
$$;

-- ------------------------------------------------------------
-- OnlyMonsters-Daten
-- ------------------------------------------------------------
create table if not exists bt_creators (
  om_account_id       bigint primary key,
  platform            text not null,
  platform_account_id text not null,
  username            text,
  name                text,
  avatar              text,
  active              boolean not null default true,
  updated_at          timestamptz not null default now(),
  unique (platform, platform_account_id)
);

-- Mitarbeiter in OnlyMonsters (Chatter). sender.user_id in Nachrichten zeigt hierauf.
create table if not exists bt_om_members (
  id          bigint primary key,
  name        text,
  custom_name text,
  updated_at  timestamptz not null default now()
);

create table if not exists bt_fans (
  om_account_id bigint not null references bt_creators(om_account_id) on delete cascade,
  fan_id        text not null,
  username      text,
  custom_name   text,
  updated_at    timestamptz not null default now(),
  primary key (om_account_id, fan_id)
);

create table if not exists bt_subscriptions (
  id                  bigserial primary key,
  om_account_id       bigint not null references bt_creators(om_account_id) on delete cascade,
  fan_id              text not null,
  subscribed_at       timestamptz not null,
  expires_at          timestamptz,
  price_gross         numeric,
  regular_price_gross numeric,
  action              text,
  type                text,
  synced_at           timestamptz not null default now(),
  unique (om_account_id, fan_id, subscribed_at)
);
create index if not exists bt_subscriptions_time_idx on bt_subscriptions (subscribed_at desc);

create table if not exists bt_transactions (
  id            text primary key,
  om_account_id bigint not null references bt_creators(om_account_id) on delete cascade,
  fan_id        text,
  amount        numeric not null,
  type          text,
  status        text,
  occurred_at   timestamptz not null,
  synced_at     timestamptz not null default now()
);
create index if not exists bt_transactions_time_idx on bt_transactions (occurred_at desc);

-- Welcome-Status je Fan und Creator (jeweils für das letzte Abo)
create table if not exists bt_welcome_status (
  om_account_id      bigint not null references bt_creators(om_account_id) on delete cascade,
  fan_id             text not null,
  subscribed_at      timestamptz not null,
  status             text not null check (status in ('replied', 'seen', 'unseen', 'no_message')),
  welcome_sent_at    timestamptz,
  welcome_is_auto    boolean,
  first_fan_reply_at timestamptz,
  last_outgoing_at   timestamptz,
  last_chatter_id    bigint,
  checked_at         timestamptz not null default now(),
  primary key (om_account_id, fan_id)
);
create index if not exists bt_welcome_status_sub_idx on bt_welcome_status (subscribed_at desc);

create table if not exists bt_webhook_events (
  id          bigserial primary key,
  type        text not null,
  received_at timestamptz not null default now(),
  payload     jsonb not null
);

create table if not exists bt_sync_runs (
  id          bigserial primary key,
  kind        text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  status      text not null default 'running' check (status in ('running', 'success', 'partial', 'failed')),
  detail      jsonb
);

-- ------------------------------------------------------------
-- RLS: Team liest, nur Service Role schreibt
-- ------------------------------------------------------------
alter table bt_team_members   enable row level security;
alter table bt_creators       enable row level security;
alter table bt_om_members     enable row level security;
alter table bt_fans           enable row level security;
alter table bt_subscriptions  enable row level security;
alter table bt_transactions   enable row level security;
alter table bt_welcome_status enable row level security;
alter table bt_webhook_events enable row level security;
alter table bt_sync_runs      enable row level security;

create policy bt_team_members_read on bt_team_members for select to authenticated
  using (email = lower(coalesce(auth.jwt() ->> 'email', '')) or bt_is_team_admin());

create policy bt_creators_read       on bt_creators       for select to authenticated using (bt_is_team_member());
create policy bt_om_members_read     on bt_om_members     for select to authenticated using (bt_is_team_member());
create policy bt_fans_read           on bt_fans           for select to authenticated using (bt_is_team_member());
create policy bt_subscriptions_read  on bt_subscriptions  for select to authenticated using (bt_is_team_member());
create policy bt_transactions_read   on bt_transactions   for select to authenticated using (bt_is_team_member());
create policy bt_welcome_status_read on bt_welcome_status for select to authenticated using (bt_is_team_member());
create policy bt_sync_runs_read      on bt_sync_runs      for select to authenticated using (bt_is_team_member());
-- bt_webhook_events: keine Lese-Policy, nur Service Role

-- ------------------------------------------------------------
-- API-Zugriff: Team liest (RLS), nur die Service Role schreibt
-- ------------------------------------------------------------
grant usage on schema public to authenticated, service_role;
grant select on bt_team_members, bt_creators, bt_om_members, bt_fans, bt_subscriptions,
  bt_transactions, bt_welcome_status, bt_sync_runs to authenticated;
grant all privileges on bt_team_members, bt_creators, bt_om_members, bt_fans, bt_subscriptions,
  bt_transactions, bt_welcome_status, bt_webhook_events, bt_sync_runs to service_role;
grant usage, select on all sequences in schema public to service_role;
revoke execute on function bt_is_team_member() from public, anon;
revoke execute on function bt_is_team_admin() from public, anon;
grant execute on function bt_is_team_member() to authenticated, service_role;
grant execute on function bt_is_team_admin() to authenticated, service_role;

commit;

-- Ersten Admin anlegen (E-Mail anpassen):
-- insert into bt_team_members (email, name, role) values ('deine@email.de', 'Tan', 'admin');
