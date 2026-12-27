-- 016: Telegram-Bot (27.12.2026). Nur additiv: zwei neue Tabellen, keine Tracker-Tabellen.
--   bt_telegram_chats:  Chats, die per „/connect <Code>“ verbunden wurden, und welche Meldungen sie bekommen.
--   bt_telegram_alerts: Postausgang und Protokoll. Jede Meldung geht je Chat höchstens einmal raus (chat_id, dedupe_key).
-- Der Bot-Token steht nur in Vercel (TELEGRAM_BOT_TOKEN), nie in der Datenbank.
begin;

create table if not exists bt_telegram_chats (
  chat_id      bigint primary key,
  title        text not null default '',
  kinds        text[] not null default '{waiting,purchase}',
  active       boolean not null default true,
  connected_by text,
  connected_at timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists bt_telegram_alerts (
  id            uuid primary key default gen_random_uuid(),
  chat_id       bigint not null references bt_telegram_chats(chat_id) on update cascade on delete cascade,
  dedupe_key    text not null,
  kind          text not null check (kind in ('waiting', 'purchase', 'new_sub')),
  om_account_id bigint not null references bt_creators(om_account_id) on update cascade on delete cascade,
  fan_id        text not null,
  since         timestamptz not null,       -- waiting: Zeitpunkt der Fan-Nachricht; sonst Kauf bzw. Abo
  body          text not null,              -- gesendeter Text (Telegram-HTML)
  status        text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'done', 'answered', 'expired', 'failed')),
  message_id    bigint,
  error         text,
  done_by       text,
  done_at       timestamptz,
  sent_at       timestamptz,
  created_at    timestamptz not null default now(),
  unique (chat_id, dedupe_key)
);
create index if not exists bt_telegram_alerts_status_idx on bt_telegram_alerts (status, created_at);
create index if not exists bt_telegram_alerts_message_idx on bt_telegram_alerts (chat_id, message_id);
create index if not exists bt_telegram_alerts_sent_idx on bt_telegram_alerts (chat_id, sent_at);
create index if not exists bt_telegram_alerts_fan_idx on bt_telegram_alerts (om_account_id, fan_id);

alter table bt_telegram_chats enable row level security;
alter table bt_telegram_alerts enable row level security;
-- Chats verwalten nur Admins; „erledigt“ braucht jeder im Team für die Alerts-Seite. Schreiben nur über die Service Role.
create policy bt_telegram_chats_read on bt_telegram_chats for select to authenticated using ((select bt_is_team_admin()));
create policy bt_telegram_alerts_read on bt_telegram_alerts for select to authenticated using ((select bt_is_team_member()));
revoke all on bt_telegram_chats, bt_telegram_alerts from anon, authenticated;
grant select on bt_telegram_chats, bt_telegram_alerts to authenticated;
grant all privileges on bt_telegram_chats, bt_telegram_alerts to service_role;

commit;
