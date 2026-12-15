-- 009: Login mit Benutzername und Creator ausblenden.
-- Nur additiv: zwei neue Spalten, ein Index. Keine Tracker-Tabelle, keine Auth-Tabelle betroffen.
--   bt_team_members.username → Anmeldung mit Benutzername statt E-Mail (klein geschrieben, eindeutig).
--   bt_creators.archived     → Creator in allen Filtern ausblenden; Daten bleiben erhalten (z. B. Alanna, raus seit 15.12.2026).
begin;

alter table bt_team_members add column if not exists username text;
do $$ begin
  alter table bt_team_members add constraint bt_team_members_username_format
    check (username is null or username ~ '^[a-z0-9._-]{2,32}$');
exception when duplicate_object then null; end $$;
create unique index if not exists bt_team_members_username_uidx on bt_team_members (username) where username is not null;

alter table bt_creators add column if not exists archived boolean not null default false;

commit;
