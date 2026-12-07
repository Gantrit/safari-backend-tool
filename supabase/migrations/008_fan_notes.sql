-- 008: Notizen sammeln. Zwei Quellen in einer Tabelle:
--   source = 'om' → in OnlyMonsters gespeicherte Fan-Notizen (auch per „Save to fan notes“ aus OM AI Notes), vom Sync kopiert.
--   source = 'ai' → eigene KI-Zusammenfassung eines Chats, per Button im Dashboard erzeugt.
-- Nur additiv: neue Tabelle und eine neue Spalte, keine Daten geändert.
begin;

create table if not exists bt_fan_notes (
  id            uuid primary key default gen_random_uuid(),
  om_account_id bigint not null references bt_creators(om_account_id) on delete cascade,
  fan_id        text not null,
  source        text not null check (source in ('om', 'ai')),
  om_note_id    text,                      -- id der OM-Notiz (nur source = 'om')
  title         text,
  note          text not null,
  summary       text,                      -- KI: kurze Zusammenfassung (steht auch am Ende von note)
  fields        jsonb,                     -- KI: [{ "label": "...", "value": "..." }]
  pinned        boolean not null default false,
  created_by    text,                      -- KI: E-Mail der Person, die den Button gedrückt hat
  message_count integer,                   -- KI: so viele Nachrichten wurden gelesen
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  collected_at  timestamptz not null default now()
);
-- NULL-Werte gelten als verschieden: KI-Notizen (om_note_id null) kollidieren nicht.
create unique index if not exists bt_fan_notes_om_uidx on bt_fan_notes (om_account_id, om_note_id);
create index if not exists bt_fan_notes_fan_idx on bt_fan_notes (om_account_id, fan_id, created_at desc);
create index if not exists bt_fan_notes_created_idx on bt_fan_notes (created_at desc);

-- Wann die OM-Notizen eines Fans zuletzt eingesammelt wurden.
alter table bt_chat_state add column if not exists notes_collected_at timestamptz;

alter table bt_fan_notes enable row level security;
create policy bt_fan_notes_read on bt_fan_notes for select to authenticated using (bt_is_team_member());
grant select on bt_fan_notes to authenticated;
grant all privileges on bt_fan_notes to service_role;

commit;
