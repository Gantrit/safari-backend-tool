# Safari Backend-Tool

Lies zuerst `README.md`. Plan und Entscheidungen: Claude-Doc „Safari Studios Backend-Tool: Plan & Bewertung“.

- Stack: Next.js 16 (App Router, `proxy.ts` statt middleware), Supabase, Vercel.
- Supabase-Projekt wird mit dem To-Do-Tool geteilt: nur additive Migrationen, keine To-Do-Tabellen anfassen, neue Tabellennamen vorher gegen `Gantrit/safari-todo-tool/supabase/migrations` prüfen.
- Alle OnlyMonsters-Aufrufe nur serverseitig (`lib/om.ts`), Keys nur in Vercel.
- Daten schreibt nur die Service Role; Team liest per RLS (`is_team_member()`).
- Fehlende Daten als `—` zeigen, nie still als 0.
- Nach Änderungen: `npm run typecheck && npm run lint && npm test && npm run build`.
