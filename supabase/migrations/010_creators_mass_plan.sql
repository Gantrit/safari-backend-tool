-- 010: Creator-Tab und Mass-Message-Plan (Tan 15.12.2026).
--   bt_creator_roster: Creator wie das Team sie nennt (Nina = Angelique, zwei OF-Accounts), auch ohne OnlyMonsters-Account.
--   bt_mm_plan:        3 Mass Messages pro Creator und Tag (bisher Google Sheet), mit Verknüpfung zur gesendeten OM-Mass-Message.
--   bt_mm_week:        Wochenstatus des Plans (Entwurf → zur Freigabe → freigegeben / Änderungen).
--   bt_fan_notes:      zusätzlich source = 'manual' (Notizen, die das Team im Creator-Tab schreibt).
-- Nur additiv: neue Tabellen, eine erweiterte CHECK-Regel. Keine Daten werden geändert oder gelöscht, keine Tracker-Tabellen.
begin;

create table if not exists bt_creator_roster (
  slug           text primary key check (slug ~ '^[a-z0-9-]{1,40}$'),
  name           text not null,              -- Stage-/Anzeigename (Nina)
  alias          text,                       -- interner Name (Angelique)
  om_account_ids bigint[] not null default '{}',
  active         boolean not null default true,
  sort           integer not null default 100,
  mm_language    text not null default 'en' check (mm_language in ('en', 'de', 'es')),
  plan_due_dow   smallint not null default 0 check (plan_due_dow between 0 and 6), -- 0 = Sonntag, 4 = Donnerstag
  team           text,
  niche          text,
  updated_by     text,
  updated_at     timestamptz not null default now()
);

create table if not exists bt_mm_plan (
  id            uuid primary key default gen_random_uuid(),
  creator_slug  text not null references bt_creator_roster(slug) on update cascade on delete cascade,
  day           date not null,
  slot          smallint not null check (slot between 1 and 6),
  kind          text not null default 'picture' check (kind in ('audio', 'picture', 'video', 'eyecatcher')),
  text          text not null default '',
  instruction   text not null default '',
  duration      text,                         -- z. B. „5-10 sec“
  time_of_day   text check (time_of_day in ('morning', 'midday', 'evening')),
  price         numeric check (price is null or price >= 0),
  status        text not null default 'planned' check (status in ('planned', 'ready', 'sent', 'skipped')),
  om_account_id bigint,                       -- manuell verknüpfte OM-Mass-Message (sonst automatische Zuordnung)
  om_mass_id    text,
  created_by    text,
  updated_by    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (creator_slug, day, slot)
);
create index if not exists bt_mm_plan_day_idx on bt_mm_plan (day);

create table if not exists bt_mm_week (
  creator_slug text not null references bt_creator_roster(slug) on update cascade on delete cascade,
  week_start   date not null,                 -- Montag
  status       text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'changes')),
  comment      text,
  submitted_by text,
  submitted_at timestamptz,
  reviewed_by  text,
  reviewed_at  timestamptz,
  updated_at   timestamptz not null default now(),
  primary key (creator_slug, week_start)
);

-- Notizen aus dem Creator-Tab
alter table bt_fan_notes drop constraint if exists bt_fan_notes_source_check;
alter table bt_fan_notes add constraint bt_fan_notes_source_check check (source in ('om', 'ai', 'manual'));

alter table bt_creator_roster enable row level security;
alter table bt_mm_plan enable row level security;
alter table bt_mm_week enable row level security;
create policy bt_creator_roster_read on bt_creator_roster for select to authenticated using (bt_is_team_member());
create policy bt_mm_plan_read on bt_mm_plan for select to authenticated using (bt_is_team_member());
create policy bt_mm_week_read on bt_mm_week for select to authenticated using (bt_is_team_member());
grant select on bt_creator_roster, bt_mm_plan, bt_mm_week to authenticated;
grant all privileges on bt_creator_roster, bt_mm_plan, bt_mm_week to service_role;

-- Creator-Stand 15.12.2026 (Tan). Alanna ist raus: inaktiv, Daten bleiben. Naomi, Katanda, Rina haben noch keinen OM-Account im Tool.
insert into bt_creator_roster (slug, name, alias, om_account_ids, active, sort, mm_language, plan_due_dow, team, niche) values
  ('nina',     'Nina',    'Angelique', '{74077,74078}', true,  10, 'en', 4, 'Team 2', 'MILF, mom of two, rave'),
  ('lana',     'Lana',    'Ella',      '{84188}',       true,  20, 'de', 0, 'Team 2', null),
  ('natalia',  'Natalia', 'Caren',     '{77266}',       true,  30, 'en', 0, 'Team 2', null),
  ('justin',   'Justin',  null,        '{91568}',       true,  40, 'en', 0, null,     null),
  ('naomi',    'Naomi',   null,        '{}',            true,  50, 'en', 0, 'Team 1', 'MILF'),
  ('katanda',  'Katanda', null,        '{}',            true,  60, 'en', 0, 'Team 1', null),
  ('rina',     'Rina',    'Giuliana',  '{}',            true,  70, 'en', 0, null,     'Anime, cosplay'),
  ('alanna',   'Alanna',  null,        '{51032}',       false, 90, 'en', 0, 'Team 1', null)
on conflict (slug) do nothing;

commit;
