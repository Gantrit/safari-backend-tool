-- 001: Grundschema für das Safari Backend-Tool (MVP)
-- Läuft im Supabase-Projekt des To-Do-Tools mit (Free-Plan: nur 2 Projekte).
-- Geprüft: keiner dieser Tabellen- oder Funktionsnamen existiert im To-Do-Tool.
-- Die Migration ist rein additiv und ändert keine bestehende To-Do-Tabelle.
-- Ausführen im SQL Editor dieses Projekts.
-- Alle Daten kommen aus OnlyMonsters und werden nur serverseitig (Service Role) geschrieben.
-- Team-Mitglieder (Admin, Chatter) dürfen lesen.

begin;

-- ------------------------------------------------------------
-- Team und Rollen
-- ------------------------------------------------------------
create table if not exists team_members (
  email      text primary key check (email = lower(email)),
  name       text,
  role       text not null check (role in ('admin', 'chatter')),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function is_team_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from team_members
    where email = lower(coalesce(auth.jwt() ->> 'email', '')) and active
  );
$$;

create or replace function is_team_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from team_members
    where email = lower(coalesce(auth.jwt() ->> 'email', '')) and active and role = 'admin'
  );
$$;

-- ------------------------------------------------------------
-- OnlyMonsters-Daten
-- ------------------------------------------------------------
create table if not exists creators (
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
create table if not exists om_members (
  id          bigint primary key,
  name        text,
  custom_name text,
  updated_at  timestamptz not null default now()
);

create table if not exists fans (
  om_account_id bigint not null references creators(om_account_id) on delete cascade,
  fan_id        text not null,
  username      text,
  custom_name   text,
  updated_at    timestamptz not null default now(),
  primary key (om_account_id, fan_id)
);

create table if not exists subscriptions (
  id                  bigserial primary key,
  om_account_id       bigint not null references creators(om_account_id) on delete cascade,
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
create index if not exists subscriptions_time_idx on subscriptions (subscribed_at desc);

create table if not exists transactions (
  id            text primary key,
  om_account_id bigint not null references creators(om_account_id) on delete cascade,
  fan_id        text,
  amount        numeric not null,
  type          text,
  status        text,
  occurred_at   timestamptz not null,
  synced_at     timestamptz not null default now()
);
create index if not exists transactions_time_idx on transactions (occurred_at desc);

-- Welcome-Status je Fan und Creator (jeweils für das letzte Abo)
create table if not exists welcome_status (
  om_account_id      bigint not null references creators(om_account_id) on delete cascade,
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
create index if not exists welcome_status_sub_idx on welcome_status (subscribed_at desc);

create table if not exists webhook_events (
  id          bigserial primary key,
  type        text not null,
  received_at timestamptz not null default now(),
  payload     jsonb not null
);

create table if not exists sync_runs (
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
alter table team_members   enable row level security;
alter table creators       enable row level security;
alter table om_members     enable row level security;
alter table fans           enable row level security;
alter table subscriptions  enable row level security;
alter table transactions   enable row level security;
alter table welcome_status enable row level security;
alter table webhook_events enable row level security;
alter table sync_runs      enable row level security;

create policy team_members_read on team_members for select to authenticated
  using (email = lower(coalesce(auth.jwt() ->> 'email', '')) or is_team_admin());

create policy creators_read       on creators       for select to authenticated using (is_team_member());
create policy om_members_read     on om_members     for select to authenticated using (is_team_member());
create policy fans_read           on fans           for select to authenticated using (is_team_member());
create policy subscriptions_read  on subscriptions  for select to authenticated using (is_team_member());
create policy transactions_read   on transactions   for select to authenticated using (is_team_member());
create policy welcome_status_read on welcome_status for select to authenticated using (is_team_member());
create policy sync_runs_read      on sync_runs      for select to authenticated using (is_team_member());
-- webhook_events: keine Lese-Policy, nur Service Role

commit;

-- Ersten Admin anlegen (E-Mail anpassen):
-- insert into team_members (email, name, role) values ('deine@email.de', 'Tan', 'admin');
