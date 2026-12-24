-- 012: Checklisten und Shift Reports (24.12.2026). Nur additiv: drei neue Tabellen, keine Tracker-Tabellen.
--   bt_checklist_items: Punkte der täglichen Checklisten, im Tool pflegbar (Admin). audience 'manager' = eine gemeinsame Liste pro Tag,
--                       'chatter' = jede Person hakt für sich ab. sections: start/mid/end (3x-Check) und once (einmal pro Tag).
--   bt_checklist_marks: gesetzte Haken. title hält den Wortlaut von damals fest, falls ein Punkt später umbenannt wird.
--   bt_shift_reports:   Shift Report im kompakten Format (Datum, Shift, Creator, Gross, Net, MM-Antworten, Chat Engagements, …).
begin;

create table if not exists bt_checklist_items (
  id          uuid primary key default gen_random_uuid(),
  audience    text not null default 'manager' check (audience in ('manager', 'chatter')),
  sections    text[] not null check (cardinality(sections) > 0 and sections <@ array['start', 'mid', 'end', 'once']),
  title       text not null check (length(title) between 1 and 200),
  title_de    text,
  per_chatter boolean not null default false,
  sort        integer not null default 100,
  active      boolean not null default true,
  updated_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists bt_checklist_marks (
  day      date not null,
  owner    text not null default '',   -- '' = gemeinsame Manager-Liste, sonst E-Mail der Person
  item_id  uuid not null references bt_checklist_items(id) on delete restrict,
  section  text not null check (section in ('start', 'mid', 'end', 'once')),
  subject  text not null default '',   -- Chatter-ID bei per_chatter, sonst leer
  title    text not null,
  done_by  text not null,
  done_at  timestamptz not null default now(),
  primary key (day, owner, item_id, section, subject)
);
create index if not exists bt_checklist_marks_item_idx on bt_checklist_marks (item_id);

create table if not exists bt_shift_reports (
  id               uuid primary key default gen_random_uuid(),
  day              date not null,
  shift            smallint not null check (shift between 1 and 3),
  creator_slug     text not null references bt_creator_roster(slug) on update cascade on delete restrict,
  gross            numeric check (gross >= 0),
  net              numeric check (net >= 0),
  mm_replies       integer check (mm_replies >= 0),
  chat_engagements integer check (chat_engagements >= 0),
  ppvs_sent        integer check (ppvs_sent >= 0),
  ppvs_unlocked    integer check (ppvs_unlocked >= 0),
  needs            text not null default '',
  buyers           text not null default '',
  notes            text not null default '',
  created_by       text not null,
  created_at       timestamptz not null default now(),
  updated_by       text,
  updated_at       timestamptz not null default now(),
  unique (day, shift, creator_slug, created_by)
);
create index if not exists bt_shift_reports_day_idx on bt_shift_reports (day desc);
create index if not exists bt_shift_reports_creator_idx on bt_shift_reports (creator_slug, day desc);

alter table bt_checklist_items enable row level security;
alter table bt_checklist_marks enable row level security;
alter table bt_shift_reports enable row level security;
-- Chatter lesen nur ihre eigene Liste und ihre eigenen Reports, Admins alles. Schreiben nur über die Service Role.
create policy bt_checklist_items_read on bt_checklist_items for select to authenticated
  using ((select bt_is_team_admin()) or (audience = 'chatter' and (select bt_is_team_member())));
create policy bt_checklist_marks_read on bt_checklist_marks for select to authenticated
  using ((select bt_is_team_admin()) or ((select bt_is_team_member()) and owner = lower(coalesce((select auth.jwt()) ->> 'email', ''))));
create policy bt_shift_reports_read on bt_shift_reports for select to authenticated
  using ((select bt_is_team_admin()) or ((select bt_is_team_member()) and created_by = lower(coalesce((select auth.jwt()) ->> 'email', ''))));
grant select on bt_checklist_items, bt_checklist_marks, bt_shift_reports to authenticated;
grant all privileges on bt_checklist_items, bt_checklist_marks, bt_shift_reports to service_role;

-- Startpunkte für die Manager-Liste, nur beim ersten Einspielen; danach im Tool pflegen.
insert into bt_checklist_items (audience, sections, title, title_de, per_chatter, sort)
select * from (values
  ('manager', array['start', 'mid', 'end'], 'Open chats checked, nobody is waiting', 'Offene Chats geprüft, niemand wartet', false, 10),
  ('manager', array['start', 'mid', 'end'], 'Mass message sent, text and media correct', 'Mass Message gesendet, Text und Medien stimmen', false, 20),
  ('manager', array['start', 'mid', 'end'], 'Chatters online and on their creators', 'Chatter online und bei ihren Creatorn', false, 30),
  ('manager', array['once'], 'Feed posts checked', 'Feedposts geprüft', false, 40),
  ('manager', array['once'], 'Stat check', 'Stat-Check', true, 50),
  ('manager', array['once'], 'Customs tracker updated', 'Customs Tracker aktualisiert', false, 60),
  ('manager', array['once'], 'Shift reports read', 'Shift Reports gelesen', false, 70)
) as v(audience, sections, title, title_de, per_chatter, sort)
where not exists (select 1 from bt_checklist_items);

commit;
