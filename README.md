# Safari Backend-Tool

Internes Dashboard für Chatter und Management von Safari Studios. Liest alle Daten
aus der OnlyMonsters-API; OnlyFans wird nie direkt angesprochen.

## MVP-Umfang

- Login mit **E-Mail oder Benutzername + Passwort** (Supabase Auth, `POST /api/auth/login` löst den Benutzernamen serverseitig auf; Migration 009
  `bt_team_members.username`), alternativ E-Mail-Link. Zugang nur für aktive Einträge in `bt_team_members` (Rollen `admin`, `chatter`).
  **Passwort vergessen** (`/api/auth/forgot`, nur für aktive Team-Mitglieder, Antwort immer gleich) schickt einen Reset-Link im Implicit Flow
  (funktioniert auch auf einem anderen Gerät): `/auth/callback` → `/auth/session` setzt die Sitzung → `/account?set=password`.
  **Mein Konto** (`/account`, Link unten in der Seitenleiste): Login-Daten, Passwort ändern, Abmelden (nur dieses Gerät, `scope: local`).
  Admin kann unter Settings Konten **direkt mit Start-Passwort anlegen** (keine E-Mail nötig) und für jedes Mitglied **„Set password“** nutzen.
  Auth-Konten werden mit dem Social Tracker geteilt: ein neues Passwort gilt dort auch; Konten werden nie gelöscht.
  Settings → **Creators**: Creator ausblenden (`bt_creators.archived`, z. B. Alanna seit 15.12.2026); Daten bleiben, Sync überspringt sie.
  Creator, die OnlyMonsters nicht mehr liefert, setzt der Sync auf `active = false`.
- **Settings** (nur Admin): Leute per E-Mail einladen, Rolle setzen, Seiten pro Person freischalten (Chatter-Standard in `lib/access.ts`, u. a. Checklists
  und Shift Reports; Traffic per Häkchen), Zugang entziehen/wiedergeben, entfernen. Regeln in `lib/access.ts`: niemand sperrt sich selbst,
  mindestens ein aktiver Admin bleibt. Einladung = Supabase-Invite (Link landet über `/auth/callback` auf `/login`, das die Sitzung aus dem
  `#access_token` setzt); hat die Person schon ein Konto (Social Tracker), bekommt sie stattdessen einen Login-Link. Auth-Konten werden nie gelöscht.
- **Dashboard**: neue Subs, Rückkehrer, Umsatz, Sales (PPV), Ø Sale, Trinkgeld und Welcome-Antwortquote pro Creator; Verlauf pro Tag
- **Neue Subs**: Aufschlüsselung Erst-Abos vs. Rückkehrer, je Gruppe beantwortet / nicht beantwortet (gesehen, nicht gesehen, keine Nachricht);
  Fan-Liste mit jedem neuen Abo des Zeitraums und Welcome-Status
  (beantwortet / gesehen, ignoriert / nicht gesehen / keine Welcome-Message), letzter Chatter. Filter in drei Stufen: 1. Creator (`fc`),
  2. Neu/Rückkehrer, 3. Status; ohne Creator-Filter nach Creator gruppiert. Button „Copy chat link“ kopiert den OnlyFans-Chat-Link
  zum Einfügen im OnlyMonsters-Browser (Strg/⌘+L = „Open Location“); OnlyMonsters hat keinen öffentlichen Deep Link. Liefert OnlyMonsters
  später ein Link-Format (z. B. über „Copy Chat Link“), in Vercel `OM_CHAT_URL_TEMPLATE` setzen (Platzhalter `{fan_id}`, `{om_account_id}`,
  `{platform_account_id}`, `{username}`), dann öffnet der Button direkt.
- **Insights** (Admin): Tagesleiste (Today, Yesterday, die 5 Tage davor; längere Zeiträume im Kalender, Standard Today), vergleicht mit Zielwerten und dem Zeitraum davor und sagt in Klartext,
  was unter Ziel liegt und was zu tun ist: Welcome-Antwortquote (Free/Trial-Erst-Abos), fehlende Welcome-Messages, Welcome gesehen ohne
  Follow-up, Mass-Message-View-/Kaufquote, bestes/schwächstes Skript, Free/Trial → erster Kauf, Chatter-Antwortzeit, PPVs pro Schicht,
  PPV-Kaufquote, Big Spender ohne PPV, Notiz-Vollständigkeit, Umsatzveränderung. Logik: `lib/insights.ts` (`buildFindings`), Tests in `tests/insights.test.ts`.
  Gruppen (Vorgabe Tan 6.12.): nur Mass Messages & Skripte, Fans (inkl. Welcome/neue Subs) und Umsatz. Chatter-Befunde (Antwortzeit, PPVs/Schicht, PPV-Kaufquote, Notizen) stehen auf **Chatters** unter der Tabelle.
- **Zielwerte** unter Settings (`bt_settings` key `targets`, Standardwerte in `lib/targets.ts`; ★ = von Tan vorgegeben). Dort auch die
  **Notiz-Vorlage** (ein Feld pro Zeile, Synonyme mit „/“) und „Fan-Historie laden“.
- **Alerts** (auch Chatter): eine To-do-Liste statt mehrerer Tabellen (Tan 6.12.). Eine Zeile pro Fan mit dem nächsten Schritt
  („Reply now“, „Follow up on the PPV“, „Send the welcome message“, „Send a follow-up“, „Send a PPV offer“), Grund, Wartezeit, Kontext
  (Ausgaben, letzte Fan-Nachricht, letzter Chatter) und Copy-chat-link. Reihenfolge `sortTodos` (rot zuerst, dann Art, Ausgaben, Wartezeit);
  „All“ zeigt die 25 dringendsten, Filter `type` = reply | welcome | followup | whales mit Zählern. Oben die Tageserinnerung „X neue Subs · Y geantwortet“.
  To-do „Notes“ (16.12.): Käufer der letzten 7 Tage ab `notes_min_spend` ($20 Gesamtausgaben), deren OM-Fan-Notizen Pflichtfelder fehlen; mit letztem Chatter.
  „Fan wartet“ ist nur mit dem OnlyMonsters-Webhook `chat.message` live (Seite zeigt einen Hinweis, wenn keiner ankommt).
- **Fan Priority** (auch Chatter): zwei Filterstufen: Liste (`view`: Priorität, wartet, aktiv im Chat, Big Spender ohne PPV) und
  Spender-Level (`seg`: Wale, Big Spender, Käufer, Free/Trial ohne Kauf, Nicht-Käufer; Ausgaben über die ganze geladene Historie) aus
  `bt_fan_summary` (View über Transaktionen und Abos). Spalten: Spender, Ausgaben, Zeitraum, PPV/Trinkgeld, letzter PPV, letzter Chat (= letzte Nachricht VOM Fan; eigene Nachrichten und angesehene Mass Messages zählen nicht; kurzes Alter 2d/1w/1mo),
  zuletzt aktiv (Fan-Nachricht, Kauf oder Abo, keine Auto-Verlängerung), abonniert seit (erstes Abo; „before …“, wenn es vor der
  geladenen Historie liegt) und „No active subscription“. Aktive Fans = OnlyMonsters `GET /accounts/{id}/fans` (Chat-Aktivität 2 Tage);
  deren Chats liest jeder Abgleich neu (`refreshActiveChats`, höchstens alle 15 Min. pro Chat, ca. 45 s Budget), damit „wartet“
  auch ohne Webhook stimmt. Für „Last chat“ liest der Abgleich außerdem einmal den Chat jedes Käufers und aktiven Abos (`backfillFanChats`, bis 100 Nachrichten,
  Migration 007: `fan_scan_at`, `scanned_from`, `scan_complete`); zeigt Fan Priority noch ungelesene Chats, liest die Seite sie danach im Hintergrund
  (`after`, `lib/fan-chat-scan.ts`, ~45 s, Sperre `chatscan:lock`). Ohne Fan-Nachricht in den gelesenen Nachrichten: „3mo+“. Kürzere Abrufe überschreiben
  bekannte Zeitpunkte nie (`mergeChatState`). Abonniert seit ohne Abo in der Historie: „before <Historienbeginn>“.
- **Top Spenders** (`/spenders`, unter Work, Migration 011, Tan 16.12.): wer im Zeitraum (Standard heute, Berlin) am meisten ausgab (PPV + Trinkgeld),
  bester Spender je Creator, Notiz-Status je Fan (vollständig / unvollständig / keine Notizen / noch nicht geprüft) gegen die Notiz-Vorlage unter Settings.
  Pflichtfelder hängen an den Gesamtausgaben: ab `notes_min_spend` ($20) die Zeilen ohne „+“, ab `notes_big_spend` ($100) alle. OM-Notizen kommen als HTML
  (`noteToText`). Letzter Chatter = `bt_chat_state.last_chatter_id` (letzte Nachricht mit sender.type chatter, wird bei jedem Chat-Lesen gesetzt).
  Beim Öffnen holt die Seite im Hintergrund Käufe der letzten 26 Std. (`syncRecentSales`, max. alle 10 Min.) und prüft Notizen veralteter Spender
  (`refreshNotesChecks`, nur OM-Notizen-Endpunkt, kein Chat wird gelesen). Der Sync prüft Käufer der letzten 3 Tage (`checkSpenderNotes`).
- **Notes** (unter Work, Migration 008 `bt_fan_notes`): OnlyMonsters AI Tools → Notes hat keine API (OpenAPI-Spec `omapi.onlymonster.ai/docs/json`,
  7.12.2026). Darum zwei Quellen: (1) in OM gespeicherte Fan-Notizen (auch AI Notes nach „Save to fan notes“) kopiert der Abgleich für Fans,
  die in 14 Tagen geschrieben haben (`collectOmNotes`, je Fan 1×/Tag), und jedes Öffnen von „Notes“ an einem Fan; (2) eigener Button
  „AI summary“ (Fan Priority, New Subs, Notes): liest bis 300 Chat-Nachrichten, setzt den Chat danach wieder auf ungelesen, Claude schreibt die Felder
  der Notiz-Vorlage plus Spending/Promises/Next topics/Avoid (`lib/ai-notes.ts`, `lib/fan-notes.ts`). Button nur mit `ANTHROPIC_API_KEY` in Vercel.
- **Creators** (unter Work, Migration 010, Tan 15.12.): eine Seite pro Creator aus `bt_creator_roster` (Stage-Name, interner Name,
  OM-Accounts, z. B. Nina = Angelique mit `ninahartman` + `ninareed`; Creator ohne OM-Account wie Naomi/Katanda/Rina sind schon da).
  Fans von High- zu Low-Spender (`bt_fan_summary`), Filter Spender / Notizen / Account, Namenssuche, Kalender für „Im Zeitraum“.
  Je Fan alle Notizen in einer Zeile: Team-Notizen (`bt_fan_notes.source = 'manual'`, „Add note“, Autor oder Admin löscht),
  KI-Zusammenfassungen und OM-Notizen. Admin legt Creator an und bearbeitet sie (Accounts, Sprache und Frist des MM-Plans, aktiv);
  Creator werden nie gelöscht, nur inaktiv (Alanna, Daten bleiben). Logik `lib/creators.ts`, Tests `tests/creators.test.ts`.
- **MM Plan** (unter Work, ersetzt das Google Sheet): 3 Mass Messages pro Creator und Tag (Mo–So) mit Typ (Audio, Bild + Text,
  Video + Text, Eyecatcher), Text, Instruction, Länge, Tageszeit, Preis, Status (geplant, Content da, gesendet, ausgelassen).
  Wochenfreigabe (`bt_mm_week`): Entwurf → „An Tan zur Freigabe“ → Admin gibt frei oder fordert Änderungen (mit Kommentar);
  Änderung nach Freigabe setzt die Woche zurück auf Entwurf. Frist: Sonntag vor der Woche, Nina Donnerstag (`plan_due_dow`).
  Tracking: geplante MM wird der gesendeten OM-Mass-Message zugeordnet (gleicher Creator, gleicher Berliner Tag, ähnlicher Text,
  oder von Hand verknüpft) und zeigt gesendet / View-Rate / Käufe / Umsatz; nicht geplante OM-Mass-Messages stehen darunter.
  Import aus Google Sheets per Kopieren/Einfügen (Spalten an der Überschrift erkannt), „Vorwoche kopieren“. Logik `lib/mass-plan.ts`,
  Tests `tests/mass-plan.test.ts`.
- **Checklists** (`/checklists`, unter Work, Migration 012): Tages-Checklisten zum Abhaken in vier Abschnitten (Start, Mitte, Ende der Schicht,
  einmal am Tag). Manager-Liste: eine gemeinsame pro Tag (nur Admin) mit Stat-Check je Chatter und den Zahlen aus `bt_chatter_daily`
  (Antwortzeit, Umsatz, PPV-Unlock-Rate; bewusst ohne Zielwerte). Chatter-Liste: jede Person hakt für sich ab, Admin sieht den Stand pro Person.
  Die Punkte stehen in der Datenbank und werden unter „Edit list“ gepflegt (interne Abläufe gehören nicht in dieses öffentliche Repo).
  Ausblenden statt löschen; Tage mit Haken behalten den Wortlaut von damals. Logik `lib/checklists.ts`, Tests `tests/checklists.test.ts`.
- **Shift Reports** (`/shift-reports`, unter Work, Migration 012): ein Report pro Tag, Shift, Creator und Person im kompakten Format
  (Gross, Net, MM-Antworten, Chat Engagements, PPVs gesendet/gekauft, What we need, Buyers, Other notes). Shifts sind fest nach philippinischer
  Zeit (6–14, 14–22, 22–6 Uhr), in Berlin also im Winter 23–7, 7–15, 15–23 und im Sommer 0–8, 8–16, 16–24 Uhr (`shiftHours`). Shift 1 zählt
  zu dem Tag, an dem sie endet; auch die Checklisten wechseln den Tag mit Beginn von Shift 1. Das Formular schlägt die passende Shift vor. Leeres Net = 80 % von Gross, andere leere
  Zahlen bleiben „—“. Kalender (Standard 7 Tage), Filter Creator/Shift, Summen nach Creator, Shift und Person. Chatter sehen und ändern nur
  eigene Reports. Logik `lib/shift-reports.ts`, Tests `tests/shift-reports.test.ts`.
- **Scripts** (`/scripts`, unter Work, Migration 013): vier Bereiche. *Scripts*: Verkaufs-Scripts als Schritte (Text, gratis Medien, PPV, Aftercare)
  mit Preisleiter, Shotlist und Kopier-Button; `{name}` wird durch den eingegebenen Fan-Namen ersetzt oder entfällt. Filter Kategorie, Creator
  (zeigt auch Scripts für alle), Sprache, Suche. *Replies*: Antworten auf Einwände, mehrere Versionen pro Situation. *Playbook*: Leitfaden-Kapitel.
  *Word check*: Text gegen die Wortliste prüfen (im Browser, nichts wird gespeichert); Treffer stehen auch an den Scripts. Alle im Team lesen,
  nur Admins legen an, bearbeiten und blenden aus. Inhalte stehen nur in der Datenbank (`bt_scripts`, `bt_script_entries`), nie in diesem
  öffentlichen Repo. Logik `lib/scripts.ts`, Tests `tests/scripts.test.ts`.
- **Mass Messages**: Mass Messages und Priority-Kampagnen aus OnlyMonsters (`bt_mass_messages`), gesendet → gesehen → gekauft,
  Ranking nach Umsatz/Kaufquote/View-Rate/schwächste, wochenweise je Creator.
- **Revenue & Conversion**: Umsatz nach Quelle × neue/alte Subs (neu = erstes Abo ≤ 30 Tage vor der Zahlung), Top-Spender,
  Neue-Subscriber-Analyse (Kaufquote, Big/Low Spender, noch abonniert, Median bis zum ersten Kauf) und Wochen-Kohorten Free/Trial → erster Kauf.
- **Chatters**: Tabelle mit Spaltenwahl (im Browser gespeichert) und Sortierung; rot = außerhalb des Zielwerts. Darunter die Chatter-Insights.
- **New Subs** nach Creator: Abo-Art (Paid/Free/Trial ergibt die neuen Subs) und „geantwortet“ als „x of y“ für Erst-Abos und Rückkehrer.
- Abgleich: täglicher Vercel-Cron, Button „Jetzt aktualisieren“ und Live-Webhooks von OnlyMonsters

## Zeiträume, Sprache, Geschwindigkeit

- Zeiträume (`lib/range.ts`): Schnellleiste Today, Yesterday, 7 days; im Menü „More“ 30 days, This/Last week (Mo–So), This/Last month, All time, eigener Zeitraum.
  Tagesgrenze immer 0 Uhr Europe/Berlin. URL-Parameter `range`, bei eigenem Zeitraum `from`/`to` (YYYY-MM-DD).
- Sprache: Englisch ist Standard, Deutsch liegt in `lib/i18n.ts`. Umschalten per Cookie `lang=de` (Button folgt).
- Speed: Funktionen laufen in `dub1` (Dublin, neben Supabase eu-west-1), Login-Prüfung per `getClaims`,
  „Jetzt aktualisieren“ holt Umsatz/Subs/Chatter sofort und prüft Welcome-Status danach im Hintergrund (`after`).

- **Neu verbundene Creator** (Migration 015, 27.12.2026): OnlyMonsters vergibt beim erneuten Verbinden eine neue Account-ID. Der Abgleich erkennt den
  Creator an `platform` + `platform_account_id` und hängt alle Daten per `bt_rekey_creator(alt, neu)` um (umkehrbar, Protokoll in `bt_sync_state` unter
  `rekey:…`). Nach fehlgeschlagenen Läufen reicht der nächste Abgleich automatisch bis vor den letzten gelungenen Lauf zurück (höchstens 45 Tage).
- **Fan-Übersicht** (Migration 014, 27.12.2026): `bt_fan_summary` liest aus der fertigen Tabelle `bt_fan_stats` (eine Zeile pro Fan) statt bei jeder Abfrage
  alle Abos und Zahlungen durchzurechnen. Trigger auf `bt_transactions` und `bt_subscriptions` halten sie in derselben Transaktion aktuell.
  Ändert sich eine Regel (was zählt als Kauf?), `bt_refresh_fan_stats` anpassen und für alle Fans einmal aufrufen.
- **Bedienung**: Kann eine Seite nicht laden, zeigt `app/(app)/error.tsx` „Try again“. Overlays teilen sich `components/use-popover.ts` (Escape, Klick daneben,
  Fokus zurück) und sind am Handy ein Blatt von unten. Menü am Handy eingeklappt (`components/sidebar.tsx`). Angeklickte Filter sind sofort markiert
  (`data-target`). Übergänge 120–180 ms (`--fast`, `--slow`), aus bei „Bewegung reduzieren“.

## Fan-Namen

Angezeigt wird überall der Name, den die Chatter in OnlyMonsters vergeben (`custom_name`, neben dem Stift), sonst `@username`, sonst „Fan <ID>“
(`fanLabel` in `lib/fan-name-queue.ts`). Der OnlyFans-Profilname (in OnlyMonsters in Klammern) kommt nicht über die API.
OnlyMonsters liefert Namen nur einzeln (`GET …/fans/{fan}`, höchstens 1 pro Sekunde für alle Creator zusammen), daher zwei Wege nach `bt_fans`:

- Cron `/api/cron/fan-names` stündlich außer 3 Uhr UTC (dann läuft der Abgleich), rund 250 Namen je Lauf: neue Subs, Käufer ohne Namen (höchste Ausgaben zuerst),
  aktive Chats, Abonnenten, zuletzt alte Namen. Nur OnlyFans-Creator (Fansly erlaubt nur 6 Abrufe pro Minute).
  Stand und Fehler des letzten Laufs: `bt_sync_state`, key `fannames:last`.
- Seiten mit Fan-Listen (`refreshShownNames`) holen fehlende oder über 24 Std. alte Namen der gezeigten Fans im Hintergrund; der nächste Aufruf zeigt sie.

## Telegram-Bot

Meldungen in die Team-Gruppe, Rückmeldung ins Tool (Migration 016). Ohne `TELEGRAM_BOT_TOKEN` ist der Bot aus.

- **OM → Tool → Telegram**: `POST /api/webhooks/onlymonster` stößt nach der Antwort die Meldungen an (`lib/telegram.ts`): „Fan is waiting“ (Zielwerte wie
  Alerts, nur für Nachrichten nach dem Verbinden), PPV-Kauf/Trinkgeld, neuer Sub (Standard aus, rund 150 am Tag). Je Gruppe unter Settings wählbar.
  Jede Meldung geht je Chat einmal raus (`bt_telegram_alerts`, `dedupe_key`), höchstens 15 pro Minute (Telegram erlaubt 20 je Gruppe).
  Antwortet ein Chatter in OnlyMonsters, hakt der Bot die Meldung ab. Chat-Texte werden nie an Telegram geschickt.
- **Telegram → Tool**: „Done“ nimmt den Fan auch von der Alerts-Seite, bis er wieder schreibt („Undo“ macht es rückgängig). `/note Text` als Antwort auf
  eine Meldung speichert eine Team-Notiz, `/open` zeigt wartende Fans. Jede Person in der verbundenen Gruppe darf das.
- **Zeitpunkt**: Es gibt keinen Minutentakt (Vercel Hobby). Geprüft wird bei jedem OM-Webhook (höchstens 1× pro Minute) und stündlich mit dem Fan-Namen-Cron.
  In ruhigen Minuten ohne jede Nachricht kommt „Fan is waiting“ deshalb später. Ohne `chat.message` in den letzten 2 Std. wird niemand als wartend gemeldet.
- **Einrichten**: 1. @BotFather → `/newbot`. 2. Token als `TELEGRAM_BOT_TOKEN` in Vercel, neu deployen. 3. Settings → Telegram bot → „Activate bot“.
  4. Bot in die Gruppe holen und dort `/connect <Code>` aus Settings schicken. 5. OnlyMonsters-Webhook mit allen vier Events (siehe Einrichtung, Punkt 6).
- Das Geheimnis für den Telegram-Webhook und der Code (30–60 Min. gültig) werden aus dem Token berechnet. Neuer Token: noch einmal „Activate bot“.

## Wie der Welcome-Status entsteht

Cron `/api/cron/welcome` alle 4 Stunden (1, 5, 9, 13, 17, 21 Uhr UTC), rund 250 Chats je Creator und Lauf: zuerst nie geprüfte neue Subs der letzten
7 Tage, danach unbeantwortete der letzten 48 Stunden erneut. Der volle Abgleich um 3 Uhr UTC prüft zusätzlich. Stand: `bt_sync_state`, `welcome:last`.
Reihenfolge: `lib/welcome-queue.ts`.

`GET /api/v0/accounts/{om_account_id}/chats/{fan_id}/messages` liefert pro Nachricht
`is_sent_by_me`, `is_new` und `sender.type`. Live geprüft am 03.12.2026:

- eigene Nachricht mit `is_new: true` = Fan hat sie noch nicht gelesen (ein Haken)
- `is_new: false` = gelesen (zwei Haken)
- `sender.type: "am"` = Auto-Message (Welcome-Message)
- jede Fan-Nachricht nach dem Abo = beantwortet

Logik: `lib/welcome.ts`, Tests: `tests/welcome.test.ts`.

**Wichtig (OnlyMonsters-Doku):** `GET …/chats/{fan}/messages` markiert einen OnlyFans-Chat als gelesen. Schrieb der Fan zuletzt,
setzt der Sync den Chat danach per `POST …/chats/{fan}/mark-as-unread` wieder auf ungelesen, damit er in der Ungelesen-Liste
der Chatter bleibt. Gelesen werden nur Chats neuer Subs, die noch nicht geantwortet haben.

Dasselbe gilt für die aktiven Chats (Fan Priority): gelesen, danach bei Bedarf wieder ungelesen.

Der Sync speichert außerdem pro Chat den Stand (`bt_chat_state`: letzte Fan-Nachricht, letzte eigene Nachricht, letzter PPV),
die Follow-ups nach der Welcome-Message, Mass Messages (45 Tage), aktive Fans, die Notiz-Prüfung neuer Subs mit Antwort
(`bt_fan_notes_check`, höchstens alle 6 Std.) und lädt pro Lauf Historie (Transaktionen, Abos) in 30-Tage-Stücken nach, so viele wie ins Zeitbudget passen, bis ein Jahr erreicht ist
(`bt_sync_state` key `history:{account}`).

## Einrichtung

Supabase läuft im Projekt des Social Trackers mit (Free-Plan erlaubt nur 2 aktive Projekte;
das To-Do-Projekt ist pausiert). Alle Tabellen und Funktionen tragen das Präfix `bt_`.

1. **Supabase (Social-Tracker-Projekt)** → SQL Editor → die Dateien in `supabase/migrations/` der Reihe nach ausführen (001, 002, …). 001–016 sind eingespielt (016 = Telegram-Bot am 27.12.2026, 012 = Checklisten/Shift Reports am 24.12.2026, 009 = Benutzername/Creator ausblenden, 010 = Creator-Roster/MM-Plan, beide 15.12.2026); 001–006 waren (005 = Insights/Alarme am 05.12.2026, 006 = Fan-Aktivität in `bt_fan_summary` am 06.12.2026).
   (bereits eingespielt am 03.12.2026).
2. Team eintragen (Admins aus dem Tracker sind schon drin):
   ```sql
   insert into bt_team_members (email, name, role) values
     ('tan@…', 'Tan', 'admin'),
     ('chatter1@…', 'Chatter 1', 'chatter');
   ```
3. **Supabase → Authentication → URL Configuration**: die Vercel-Adresse dieses Tools
   (z. B. `https://safari-backend-tool.vercel.app/auth/callback`) unter *Redirect URLs* ergänzen.
   Die *Site URL* des Social Trackers nicht ändern.
4. **Vercel** → neues Projekt aus `Gantrit/safari-backend-tool` → Environment Variables aus `.env.example`:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (aus dem Social-Tracker-Projekt),
   `ONLYMONSTER_API_KEY`, `CRON_SECRET` (beliebiger langer Zufallswert), optional `APP_TIMEZONE`, `NEW_SUB_WINDOW_HOURS`,
   optional `ANTHROPIC_API_KEY` (KI-Zusammenfassungen unter Notes), optional `TELEGRAM_BOT_TOKEN` (Telegram-Bot).
5. Deploy, einloggen, „Jetzt aktualisieren“ klicken.
6. **OnlyMonsters → API → Webhooks**: URL `https://<vercel-adresse>/api/webhooks/onlymonster`,
   Events `fans.subscription.new_subscriber`, `chat.message`, `fans.ppv.purchased` und `fans.tip.received`. Das Secret wird nur einmal angezeigt:
   als `ONLYMONSTER_WEBHOOK_SECRET` in Vercel eintragen und neu deployen.

## Entwicklung

```sh
npm ci
npm run typecheck && npm run lint && npm test && npm run build
```

Keys nie ins Repo schreiben; sie liegen nur in Vercel.

### Klick-Tests (Playwright)

Jeder Test scheitert bei Konsolenfehlern, Skriptfehlern, 5xx-Antworten, `NaN`/`undefined` im Inhalt oder zu langsamen Seiten
(`E2E_MAX_LOAD_MS`, Standard 10 s; `E2E_MAX_NAV_MS` für Klicks, Standard 8 s). Ladezeiten stehen in der Ausgabe (⏱).

| Datei | Inhalt | Läuft |
| --- | --- | --- |
| `public.spec.ts` | Login, Schutz aller Seiten und Schnittstellen (liest die Ordner, neue sind automatisch dabei) | gleichzeitig |
| `pages.spec.ts` | alle Seiten, Filter, Zeiträume; **speichert nichts** | gleichzeitig, auch live |
| `work.spec.ts` | Tests, die etwas speichern; jeder nur eigene Einträge | gleichzeitig, nur Testdaten |
| `settings.spec.ts` | Team, Rechte, Passwörter, Telegram; setzt die Testdaten vor jedem Test zurück | nacheinander |

Alle Zeiträume klickt nur der Kalender-Test durch. Die übrigen Seiten rufen sie ohne Browser ab, das prüft dasselbe und ist viel schneller.
Fehlende Testdaten sind ein Fehler (`needs(…)`), live werden sie übersprungen. Statt fester Wartezeiten auf ein Ergebnis warten (`expect.poll`).

- Test-Account: in Supabase → Authentication → *Add user* (E-Mail + Passwort, „Auto confirm“) anlegen und als `chatter` in `bt_team_members` eintragen.
  Zugangsdaten nur als Umgebungsvariablen `E2E_EMAIL` / `E2E_PASSWORD` (lokal in der Shell, in GitHub als Actions-Secrets), nie im Repo.
- Ohne Zugangsdaten laufen nur die öffentlichen Tests (Login-Seite, Weiterleitung, gesperrte Schnittstellen).
- „Refresh now“ ruft OnlyMonsters ab und läuft nur mit `E2E_REFRESH=1`.

- **Ohne Zugangsdaten, mit Testdaten:** `npm run e2e:mock` baut die App gegen `e2e/mock/server.mjs` (Ersatz für Supabase-Auth/-Tabellen und
  OnlyMonsters-Notizen, erfundene Daten in `e2e/mock/seed.mjs`) und klickt alles durch, auch Settings (Einladen, Rechte, Zugang entziehen,
  Chatter-Sicht). Läuft in GitHub Actions bei jedem Pull Request (`.github/workflows/e2e-mock.yml`), daneben Typecheck, Lint und Unit-Tests. Ändernde Settings-Tests laufen nur hier,
  nie gegen die Live-Seite.

```sh
npx playwright install chromium     # einmalig
npm run e2e:mock                    # alles mit Testdaten, ohne Secrets
E2E_EMAIL=… E2E_PASSWORD=… npm run e2e                 # gegen die Live-Seite
E2E_BASE_URL=https://<preview>.vercel.app npm run e2e  # anderes Ziel
npm run build && E2E_LOCAL=1 npm run e2e               # lokaler Build
```

Ist Port 3100 oder 54329 belegt, bricht der Lauf ab, damit nie still ein alter Build getestet wird; `E2E_REUSE=1` benutzt den laufenden Server bewusst weiter.
Kennt der Mock eine Tabelle oder einen Filter nicht, antwortet er mit einem Fehler: Tabelle in `seed.mjs`, Filter in `server.mjs` ergänzen.

GitHub Actions (`.github/workflows/e2e.yml`) startet die Tests nach jedem Production-Deploy und per Hand (Actions → *E2E click tests* → *Run workflow*);
der Bericht liegt als Artefakt `playwright-report` am Lauf.

### Agent-Skills

`.claude/skills/` enthält ausgewählte Skills (Liste und Herkunft: `.claude/skills/THIRD_PARTY.md`), darunter `playwright-cli`
für spontane Browser-Checks durch Claude.

## Grenzen

- OnlyMonsters erlaubt 1 Chat-Abruf pro Sekunde und Creator. Ein Abgleich prüft deshalb höchstens
  ca. 200 Sekunden lang; Rest wird beim nächsten Lauf geprüft (nie geprüfte Subs zuerst).
- Vercel Hobby erlaubt je Cron-Eintrag nur einen Lauf am Tag (mehrere Einträge zu verschiedenen Uhrzeiten gehen). Zwischen den Abgleichen halten Webhooks
  „beantwortet“ aktuell; „gesehen“ kommt nur per Abgleich (Button oder Cron).
- Umsatz = Summe der OnlyMonsters-Transaktionen (brutto laut OM, inkl. Abos, PPV, Trinkgeld).
