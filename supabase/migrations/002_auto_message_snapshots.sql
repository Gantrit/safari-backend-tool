-- 002: Tägliche Zahlen der Welcome-Message aus OnlyMonsters
-- OnlyMonsters liefert pro Auto-Message-Kampagne nur Summen seit Start. Jeder Sync speichert
-- einen Stand; die Differenz zweier Stände ergibt die Zahlen pro Tag.
-- Rein additiv, Präfix bt_, keine Tracker-Tabelle betroffen.

begin;

create table if not exists bt_auto_message_snapshots (
  id                    bigserial primary key,
  om_account_id         bigint not null references bt_creators(om_account_id) on delete cascade,
  campaign_id           text not null,
  trigger               text not null,
  status                text,
  campaign_created_at   timestamptz,
  taken_at              timestamptz not null default now(),
  targeted              integer,
  sent                  integer,
  unsent                integer,
  replied               integer,
  purchased             integer,
  purchased_gross       numeric,
  follow_up             jsonb
);
create index if not exists bt_auto_message_snapshots_idx on bt_auto_message_snapshots (om_account_id, campaign_id, taken_at desc);

alter table bt_auto_message_snapshots enable row level security;
create policy bt_auto_message_snapshots_read on bt_auto_message_snapshots for select to authenticated using (bt_is_team_member());
grant select on bt_auto_message_snapshots to authenticated;
grant all privileges on bt_auto_message_snapshots to service_role;
grant usage, select on sequence bt_auto_message_snapshots_id_seq to service_role;

commit;
