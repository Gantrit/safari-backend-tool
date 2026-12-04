# Safari Backend-Tool

Internes Dashboard für Chatter und Management von Safari Studios. Liest alle Daten
aus der OnlyMonsters-API; OnlyFans wird nie direkt angesprochen.

## MVP-Umfang

- Login per E-Mail-Link oder Passwort (Supabase Auth), Zugang nur für Einträge in `bt_team_members` (Rollen `admin`, `chatter`)
- **Settings** (nur Admin): Leute per E-Mail einladen, Rolle setzen, Seiten pro Person freischalten (Chatter-Standard: Overview, New Subs,
  Welcome, Chatters; Traffic per Häkchen), Zugang entziehen/wiedergeben, entfernen. Regeln in `lib/access.ts`: niemand sperrt sich selbst,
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
- Abgleich: täglicher Vercel-Cron, Button „Jetzt aktualisieren“ und Live-Webhooks von OnlyMonsters

## Zeiträume, Sprache, Geschwindigkeit

- Zeiträume (`lib/range.ts`): Schnellleiste Today, Yesterday, 7 days; im Menü „More“ 30 days, This/Last week (Mo–So), This/Last month, All time, eigener Zeitraum.
  Tagesgrenze immer 0 Uhr Europe/Berlin. URL-Parameter `range`, bei eigenem Zeitraum `from`/`to` (YYYY-MM-DD).
- Sprache: Englisch ist Standard, Deutsch liegt in `lib/i18n.ts`. Umschalten per Cookie `lang=de` (Button folgt).
- Speed: Funktionen laufen in `dub1` (Dublin, neben Supabase eu-west-1), Login-Prüfung per `getClaims`,
  „Jetzt aktualisieren“ holt Umsatz/Subs/Chatter sofort und prüft Welcome-Status danach im Hintergrund (`after`).

## Wie der Welcome-Status entsteht

`GET /api/v0/accounts/{om_account_id}/chats/{fan_id}/messages` liefert pro Nachricht
`is_sent_by_me`, `is_new` und `sender.type`. Live geprüft am 03.12.2026:

- eigene Nachricht mit `is_new: true` = Fan hat sie noch nicht gelesen (ein Haken)
- `is_new: false` = gelesen (zwei Haken)
- `sender.type: "am"` = Auto-Message (Welcome-Message)
- jede Fan-Nachricht nach dem Abo = beantwortet

Logik: `lib/welcome.ts`, Tests: `tests/welcome.test.ts`.

## Einrichtung

Supabase läuft im Projekt des Social Trackers mit (Free-Plan erlaubt nur 2 aktive Projekte;
das To-Do-Projekt ist pausiert). Alle Tabellen und Funktionen tragen das Präfix `bt_`.

1. **Supabase (Social-Tracker-Projekt)** → SQL Editor → die Dateien in `supabase/migrations/` der Reihe nach ausführen (001, 002, …). 001–003 sind seit 04.12.2026 eingespielt; 004 (Seitenrechte, Settings) vor dem Deploy einspielen.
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
   `ONLYMONSTER_API_KEY`, `CRON_SECRET` (beliebiger langer Zufallswert), optional `APP_TIMEZONE`, `NEW_SUB_WINDOW_HOURS`.
5. Deploy, einloggen, „Jetzt aktualisieren“ klicken.
6. **OnlyMonsters → API → Webhooks**: URL `https://<vercel-adresse>/api/webhooks/onlymonster`,
   Events `fans.subscription.new_subscriber` und `chat.message`. Das Secret wird nur einmal angezeigt:
   als `ONLYMONSTER_WEBHOOK_SECRET` in Vercel eintragen und neu deployen.

## Entwicklung

```sh
npm ci
npm run typecheck && npm run lint && npm test && npm run build
```

Keys nie ins Repo schreiben; sie liegen nur in Vercel.

### Klick-Tests (Playwright)

`e2e/` klickt durch alle Seiten, Creator-/Status-Filter, den Kalender (Schnellwahl, alle Zeiträume im Menü, eigener Zeitraum),
Seitennavigation, Notizen, „Open chat“-Links, „Refresh now“ und Abmelden. Jeder Test scheitert bei Konsolenfehlern,
Skriptfehlern, 5xx-Antworten, `NaN`/`undefined` im Inhalt oder zu langsamen Seiten (`E2E_MAX_LOAD_MS`, Standard 10 s;
`E2E_MAX_NAV_MS` für Klicks, Standard 8 s). Ladezeiten stehen in der Ausgabe (⏱).

- Test-Account: in Supabase → Authentication → *Add user* (E-Mail + Passwort, „Auto confirm“) anlegen und als `chatter` in `bt_team_members` eintragen.
  Zugangsdaten nur als Umgebungsvariablen `E2E_EMAIL` / `E2E_PASSWORD` (lokal in der Shell, in GitHub als Actions-Secrets), nie im Repo.
- Ohne Zugangsdaten laufen nur die öffentlichen Tests (Login-Seite, Weiterleitung, `/api/sync` gesperrt).
- „Refresh now“ ruft OnlyMonsters ab und läuft nur mit `E2E_REFRESH=1`.

- **Ohne Zugangsdaten, mit Testdaten:** `npm run e2e:mock` baut die App gegen `e2e/mock/server.mjs` (Ersatz für Supabase-Auth/-Tabellen und
  OnlyMonsters-Notizen, erfundene Daten in `e2e/mock/seed.mjs`) und klickt alles durch, auch Settings (Einladen, Rechte, Zugang entziehen,
  Chatter-Sicht). Läuft in GitHub Actions bei jedem Pull Request (`.github/workflows/e2e-mock.yml`). Ändernde Settings-Tests laufen nur hier,
  nie gegen die Live-Seite.

```sh
npx playwright install chromium     # einmalig
npm run e2e:mock                    # alles mit Testdaten, ohne Secrets
E2E_EMAIL=… E2E_PASSWORD=… npm run e2e                 # gegen die Live-Seite
E2E_BASE_URL=https://<preview>.vercel.app npm run e2e  # anderes Ziel
npm run build && E2E_LOCAL=1 npm run e2e               # lokaler Build
```

GitHub Actions (`.github/workflows/e2e.yml`) startet die Tests nach jedem Production-Deploy und per Hand (Actions → *E2E click tests* → *Run workflow*);
der Bericht liegt als Artefakt `playwright-report` am Lauf.

### Agent-Skills

`.claude/skills/` enthält ausgewählte Skills (Liste und Herkunft: `.claude/skills/THIRD_PARTY.md`), darunter `playwright-cli`
für spontane Browser-Checks durch Claude.

## Grenzen

- OnlyMonsters erlaubt 1 Chat-Abruf pro Sekunde und Creator. Ein Abgleich prüft deshalb höchstens
  ca. 200 Sekunden lang; Rest wird beim nächsten Lauf geprüft (nie geprüfte Subs zuerst).
- Vercel Hobby erlaubt nur einen täglichen Cron. Zwischen den Läufen halten Webhooks
  „beantwortet“ aktuell; „gesehen“ kommt nur per Abgleich (Button oder Cron).
- Umsatz = Summe der OnlyMonsters-Transaktionen (brutto laut OM, inkl. Abos, PPV, Trinkgeld).
