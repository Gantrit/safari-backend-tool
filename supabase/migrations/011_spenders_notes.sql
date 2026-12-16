-- Top Spenders + Notizen-Prüfung (16.12.2026). Nur additiv: zwei Spalten in bt_chat_state, ein Index.
-- Zuständiger Chatter = wer zuletzt als Chatter (sender.type chatter) in den Chat geschrieben hat.
begin;

alter table bt_chat_state add column if not exists last_chatter_id bigint;
alter table bt_chat_state add column if not exists last_chatter_at timestamptz;

create index if not exists bt_transactions_fan_time_idx on bt_transactions (om_account_id, fan_id, occurred_at desc);

commit;
