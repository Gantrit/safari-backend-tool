import fs from 'node:fs';
import path from 'node:path';
import { test, expect, MAX_LOAD_MS } from './fixtures';

// Läuft ohne Login: Login-Seite und Schutz der App-Seiten.
test('login page loads fast and switches login method', async ({ page }) => {
  const start = Date.now();
  await page.goto('/login', { waitUntil: 'load' });
  expect(Date.now() - start).toBeLessThan(MAX_LOAD_MS);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  // Standard: Passwort mit E-Mail oder Benutzername.
  await expect(page.getByLabel('Email or username')).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect.poll(() => formClipped(page)).toBe(false);
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Email link' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send login link' })).toBeVisible();
  await expect.poll(() => formClipped(page)).toBe(false);
  await page.getByRole('button', { name: 'Password', exact: true }).click();
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: 'Reset password' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send reset link' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('unknown username gets a plain error, no hint which part was wrong', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email or username').fill('no-such-user-e2e');
  await page.getByLabel('Password', { exact: true }).fill('whatever-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('status')).toHaveText('Wrong username, email or password.');
  await expect(page).toHaveURL(/\/login$/);
});

test('expired email link shows a message', async ({ page }) => {
  await page.goto('/auth/callback?error=access_denied');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('status')).toContainText('invalid or expired');
});

// Formular darf nicht abgeschnitten sein (Bug: fremde .stack-Regel machte es 10px hoch).
async function formClipped(page: import('@playwright/test').Page) {
  return page.locator('.login-card form').evaluate(form => {
    const box = form.getBoundingClientRect();
    const emailField = form.querySelector('input')!.getBoundingClientRect();
    const submit = form.querySelector('button')!.getBoundingClientRect();
    return form.scrollHeight > form.clientHeight + 1 || emailField.bottom > box.bottom + 1 || submit.bottom > box.bottom + 1 || submit.top < emailField.bottom;
  });
}

// Aus dem Ordner gelesen: Eine neue Seite oder Schnittstelle ist automatisch dabei.
const files = (dir: string, name: string) => fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(f => path.basename(f) === name).map(f => path.dirname(f).replaceAll('\\', '/'));

test('every page sends signed-out visitors to the login', async ({ page, request }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  const pages = files('app/(app)', 'page.tsx').map(dir => `/${dir === '.' ? '' : dir.replace('[slug]', 'alpha')}`);
  expect(pages.length).toBeGreaterThan(15);
  for (const address of pages) {
    const res = await request.get(address, { maxRedirects: 0 });
    expect(res.status(), address).toBe(307);
    expect(new URL(res.headers().location, res.url()).pathname, address).toBe('/login');
  }
});

test('every API refuses anonymous calls', async ({ request }) => {
  // Anmelden, Abmelden und „Passwort vergessen“ sind absichtlich offen; ihre Klick-Tests stehen oben und in settings.spec.ts.
  const routes = files('app/api', 'route.ts').filter(dir => !dir.startsWith('auth/'));
  expect(routes.length).toBeGreaterThan(10);
  for (const route of routes) {
    const isPost = /export (async )?function POST/.test(fs.readFileSync(`app/api/${route}/route.ts`, 'utf8'));
    const res = isPost ? await request.post(`/api/${route}`, { data: {} }) : await request.get(`/api/${route}`);
    // 503: Webhook ohne hinterlegtes Secret nimmt gar nichts an.
    expect(route.startsWith('webhooks/') ? [401, 503] : [401], `/api/${route}`).toContain(res.status());
  }
});

test('the icon exists under both addresses browsers ask for', async ({ request }) => {
  for (const address of ['/icon.svg', '/favicon.ico']) {
    const res = await request.get(address, { maxRedirects: 0 });
    expect(res.status(), address).toBe(200);
    expect(res.headers()['content-type'], address).toContain('image/svg+xml');
  }
});
