import { defineConfig, devices } from '@playwright/test';

// Klick-Tests (End-to-End). Standard-Ziel ist die Live-Seite; E2E_BASE_URL überschreibt das,
// E2E_LOCAL=1 startet stattdessen den lokalen Build (`npm run build` vorher).
// Login nur über E2E_EMAIL / E2E_PASSWORD aus der Umgebung (GitHub Secrets oder lokale Shell), nie im Repo.
// E2E_MOCK=1 (npm run e2e:mock): baut die App gegen e2e/mock/server.mjs (erfundene Daten, Admin-Login) und klickt alles
// durch, auch Settings mit Einladen/Rechten. Braucht keine echten Zugangsdaten.
const mock = process.env.E2E_MOCK === '1';
const local = mock || process.env.E2E_LOCAL === '1';
const baseURL = local ? 'http://127.0.0.1:3100' : process.env.E2E_BASE_URL || 'https://safari-backend-tool.vercel.app';
const MOCK_URL = 'http://127.0.0.1:54329';
if (mock) {
  process.env.E2E_EMAIL ||= 'admin@test.local';
  process.env.E2E_PASSWORD ||= 'mock-password';
}
const mockEnv = {
  NEXT_PUBLIC_SUPABASE_URL: MOCK_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'mock-anon', SUPABASE_SERVICE_ROLE_KEY: 'mock-service',
  ONLYMONSTER_API_BASE_URL: MOCK_URL, ONLYMONSTER_API_KEY: 'mock', CRON_SECRET: 'mock',
  TELEGRAM_API_BASE_URL: MOCK_URL, TELEGRAM_BOT_TOKEN: '1:mock', ONLYMONSTER_WEBHOOK_SECRET: 'mock-om',
};
// Läuft auf dem Port noch ein alter Server, würde sonst still der alte Build getestet. E2E_REUSE=1 erlaubt es bewusst (schneller beim Schreiben von Tests).
const reuse = process.env.E2E_REUSE === '1';
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: './e2e',
  timeout: mock ? 45_000 : 180_000,
  expect: { timeout: mock ? 10_000 : 20_000 },
  fullyParallel: true,
  // Live-Seite und OnlyMonsters nicht überlasten.
  workers: mock ? 4 : 2,
  // Die Wiederholung zeichnet nur auf, was schiefging. Ein Test, der erst beim zweiten Mal klappt, gilt mit Testdaten als Fehler.
  retries: process.env.CI ? 1 : 0,
  failOnFlakyTests: mock,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL,
    locale: 'en-GB',
    timezoneId: 'Europe/Berlin',
    trace: process.env.CI ? 'on-first-retry' : 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath },
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    { name: 'public', testMatch: /public\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
    {
      name: 'pages',
      testMatch: /pages\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], storageState: 'e2e/.auth/user.json' },
    },
    {
      name: 'work',
      testMatch: /work\.spec\.ts/,
      dependencies: ['pages'],
      use: { ...devices['Desktop Chrome'], storageState: 'e2e/.auth/user.json' },
    },
    {
      name: 'settings',
      testMatch: /settings\.spec\.ts/,
      dependencies: ['work'],
      // Setzt vor jedem Test die Testdaten zurück, deshalb nacheinander.
      fullyParallel: false,
      use: { ...devices['Desktop Chrome'], storageState: 'e2e/.auth/user.json' },
    },
    // Abmelden zuletzt, damit es die Sitzung der anderen Tests nicht stört.
    {
      name: 'logout',
      testMatch: /logout\.spec\.ts/,
      dependencies: ['settings'],
      use: { ...devices['Desktop Chrome'], storageState: 'e2e/.auth/user.json' },
    },
  ],
  webServer: mock
    ? [
      { command: 'node e2e/mock/server.mjs', url: `${MOCK_URL}/__mock/outbox`, reuseExistingServer: reuse },
      { command: 'npm run build && npm run start -- -p 3100', url: 'http://127.0.0.1:3100/login', env: { ...process.env, ...mockEnv } as Record<string, string>, reuseExistingServer: reuse, timeout: 300_000 },
    ]
    : local ? { command: 'npm run start -- -p 3100', url: 'http://127.0.0.1:3100/login', reuseExistingServer: reuse, timeout: 120_000 } : undefined,
});
