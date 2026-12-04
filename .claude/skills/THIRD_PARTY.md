# Fremde Skills

- `code-review-and-quality`, `debugging-and-error-recovery`, `frontend-ui-engineering`, `incremental-implementation`,
  `performance-optimization`, `security-and-hardening`, `shipping-and-launch`, `test-driven-development`:
  aus [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) (MIT, © 2025 Addy Osmani), Stand siehe `skills-lock.json`.
  Installiert mit `npx skills add addyosmani/agent-skills --skill … -a claude-code`. Aktualisieren: `npx skills update -p`.
- `playwright-cli`: aus [microsoft/playwright-cli](https://github.com/microsoft/playwright-cli) (Apache-2.0, © Microsoft).
  Braucht lokal `npm install -g @playwright/cli@latest`.

Bewusst weggelassen (Token sparen, passt nicht oder braucht anderes Werkzeug): Skills mit Interviews/Subagenten
(`interview-me`, `idea-refine`, `doubt-driven-development`, `spec-driven-development`, `planning-and-task-breakdown`),
`browser-testing-with-devtools` (Chrome-DevTools-MCP, hier ersetzt durch Playwright), Hooks und Slash-Commands des Plugins.
