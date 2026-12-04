-- 004: Seitenrechte und Einladungen im Team (Settings-Tab)
-- Rein additiv: neue Spalten in bt_team_members, keine Tracker-Tabelle betroffen.
-- pages = null → Standard der Rolle (Chatter: Overview, New Subs, Welcome, Chatters; Admin: alles).
-- Schreiben weiterhin nur per Service Role (Server-Aktionen prüfen vorher, ob der Nutzer Admin ist).

begin;

alter table bt_team_members add column if not exists pages      text[];
alter table bt_team_members add column if not exists invited_by text;
alter table bt_team_members add column if not exists invited_at timestamptz;
alter table bt_team_members add column if not exists updated_at timestamptz not null default now();

commit;
