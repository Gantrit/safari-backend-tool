-- 013: Scripts-Modul (24.12.2026). Nur additiv: zwei neue Tabellen, keine Tracker-Tabellen.
--   bt_scripts:        Verkaufs-Scripts mit Schritten (Text, gratis Medien, PPV, Aftercare). steps ist eine geordnete Liste:
--                      [{ "kind": "text|free|ppv|aftercare", "message": "", "media": "", "duration": "", "price": 10 }]
--                      creator_slug null = für alle Creator.
--   bt_script_entries: Antworten auf Einwände (reply), Leitfaden-Kapitel (guide) und Wörter für den Text-Check (word).
-- Inhalte stehen nur in der Datenbank, nicht hier: Das Repo ist öffentlich.
begin;

create table if not exists bt_scripts (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(title) between 1 and 120),
  category     text not null default 'sales' check (category in ('welcome', 'sales', 'reactivation', 'custom')),
  creator_slug text references bt_creator_roster(slug) on update cascade on delete restrict,
  language     text not null default 'en' check (language in ('en', 'de')),
  setting      text not null default '',
  steps        jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array'),
  sort         integer not null default 100,
  active       boolean not null default true,
  updated_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists bt_scripts_creator_idx on bt_scripts (creator_slug);

create table if not exists bt_script_entries (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('reply', 'guide', 'word')),
  title      text not null check (length(title) between 1 and 200),
  body       text not null default '',
  language   text not null default 'en' check (language in ('en', 'de')),
  sort       integer not null default 100,
  active     boolean not null default true,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bt_script_entries_kind_idx on bt_script_entries (kind, sort);

alter table bt_scripts enable row level security;
alter table bt_script_entries enable row level security;
-- Team liest, was eingeblendet ist; Admins auch Ausgeblendetes. Schreiben nur über die Service Role.
create policy bt_scripts_read on bt_scripts for select to authenticated
  using ((select bt_is_team_admin()) or (active and (select bt_is_team_member())));
create policy bt_script_entries_read on bt_script_entries for select to authenticated
  using ((select bt_is_team_admin()) or (active and (select bt_is_team_member())));
grant select on bt_scripts, bt_script_entries to authenticated;
grant all privileges on bt_scripts, bt_script_entries to service_role;

commit;
