# Safari Backend-Tool

Lies zuerst `README.md`. Plan und Entscheidungen: Claude-Doc „Safari Studios Backend-Tool: Plan & Bewertung“.

- Stack: Next.js 16 (App Router, `proxy.ts` statt middleware), Supabase, Vercel.
- Supabase-Projekt wird mit dem Social Tracker geteilt (`ipknvywttznpauvxdcfy`): nur additive Migrationen, alle Namen mit Präfix `bt_`, keine Tracker-Tabellen anfassen.
- Alle OnlyMonsters-Aufrufe nur serverseitig (`lib/om.ts`), Keys nur in Vercel.
- Daten schreibt nur die Service Role; Team liest per RLS (`bt_is_team_member()`).
- Fehlende Daten als `—` zeigen, nie still als 0.
- Nach Änderungen: `npm run typecheck && npm run lint && npm test && npm run build`.
- UI-Änderungen: Klick-Tests in `e2e/` mitpflegen (`npm run e2e`, siehe README). Neue Buttons/Filter dort ergänzen.
