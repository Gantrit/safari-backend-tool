import { defineConfig, devices } from '@playwright/test';

// Klick-Tests (End-to-End). Standard-Ziel ist die Live-Seite; E2E_BASE_URL überschreibt das,
// E2E_LOCAL=1 startet stattdessen den lokalen Build (`npm run build` vorher).
// Login nur über E2E_EMAIL / E2E_PASSWORD aus der Umgebung (GitHub Secrets oder lokale Shell), nie im Repo.
const local = process.env.E2E_LOCAL === '1';
const baseURL = local ? 'http://127.0.0.1:3100' : process.env.E2E_BASE_URL || 'https://safari-backend-tool.vercel.app';
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  // Live-Seite und OnlyMonsters nicht überlasten.
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL,
    locale: 'en-GB',
    timezoneId: 'Europe/Berlin',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath },
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    { name: 'public', testMatch: /public\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
    {
      name: 'app',
      testMatch: /app\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], storageState: 'e2e/.auth/user.json' },
    },
    // Abmelden zuletzt, damit es die Sitzung der anderen Tests nicht stört.
    {
      name: 'logout',
      testMatch: /logout\.spec\.ts/,
      dependencies: ['app'],
      use: { ...devices['Desktop Chrome'], storageState: 'e2e/.auth/user.json' },
    },
  ],
  webServer: local ? { command: 'npm run start -- -p 3100', url: 'http://127.0.0.1:3100/login', reuseExistingServer: true, timeout: 120_000 } : undefined,
});
