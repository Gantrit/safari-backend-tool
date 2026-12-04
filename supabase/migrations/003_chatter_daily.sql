-- 003: Chatter-Kennzahlen pro Tag aus OnlyMonsters (/api/v0/users/metrics)
-- Ein Eintrag pro Kalendertag (APP_TIMEZONE) und OnlyMonsters-Mitarbeiter. Rein additiv, Präfix bt_.

begin;

create table if not exists bt_chatter_daily (
  day            date not null,
  user_id        bigint not null,
  creator_ids    bigint[],
  metrics        jsonb not null,
  synced_at      timestamptz not null default now(),
  primary key (day, user_id)
);

alter table bt_chatter_daily enable row level security;
create policy bt_chatter_daily_read on bt_chatter_daily for select to authenticated using (bt_is_team_member());
grant select on bt_chatter_daily to authenticated;
grant all privileges on bt_chatter_daily to service_role;

commit;
