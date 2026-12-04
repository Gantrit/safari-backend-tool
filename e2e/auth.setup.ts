import fs from 'node:fs';
import path from 'node:path';
import { test as setup, expect } from '@playwright/test';
import { hasLogin } from './fixtures';

const file = 'e2e/.auth/user.json';

// Meldet einen Test-Nutzer per Passwort an und speichert die Sitzung für alle App-Tests.
// Zugangsdaten kommen nur aus E2E_EMAIL / E2E_PASSWORD (nie ins Repo schreiben).
setup('sign in with test account', async ({ page }) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!hasLogin) {
    fs.writeFileSync(file, JSON.stringify({ cookies: [], origins: [] }));
    setup.skip(true, 'E2E_EMAIL / E2E_PASSWORD not set: signed-in tests are skipped');
  }
  await page.goto('/login');
  await page.getByRole('button', { name: 'Password', exact: true }).click();
  await page.getByLabel('Email').fill(process.env.E2E_EMAIL!);
  await page.getByLabel('Password', { exact: true }).fill(process.env.E2E_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(url => !url.pathname.startsWith('/login'), { timeout: 30_000 }).catch(async () => {
    const msg = await page.getByRole('status').textContent().catch(() => '');
    throw new Error(`Login failed: ${msg || 'still on /login'}`);
  });
  expect(new URL(page.url()).pathname, 'Test account is not in bt_team_members (or inactive)').not.toBe('/not-authorized');
  await page.context().storageState({ path: file });
});
