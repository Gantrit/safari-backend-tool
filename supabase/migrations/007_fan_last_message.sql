-- 007: „Last chat“ = letzte Nachricht des Fans. Der Sync liest dafür einmal den Chat jedes Käufers und aktiven Abos
-- (danach hält die 2-Tage-Liste aktiver Fans den Stand aktuell). Nur additiv: drei neue Spalten, keine Daten geändert.
alter table bt_chat_state add column if not exists fan_scan_at   timestamptz; -- wann der Chat tief gelesen wurde
alter table bt_chat_state add column if not exists scanned_from  timestamptz; -- älteste gelesene Nachricht
alter table bt_chat_state add column if not exists scan_complete boolean;     -- ganzer Chat gelesen (keine älteren Nachrichten)
