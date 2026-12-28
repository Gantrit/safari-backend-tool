import { test as base, expect, type Browser, type Locator, type Page } from '@playwright/test';

export const hasLogin = Boolean(process.env.E2E_EMAIL && process.env.E2E_PASSWORD);
/** Lauf gegen die erfundenen Testdaten (npm run e2e:mock): Nur dort darf ein Test Daten ändern. */
export const mock = process.env.E2E_MOCK === '1';
export const MOCK_URL = 'http://127.0.0.1:54329';
// Grenzen für Ladezeiten in ms; über die Umgebung anpassbar.
export const MAX_LOAD_MS = Number(process.env.E2E_MAX_LOAD_MS || 10_000);
export const MAX_NAV_MS = Number(process.env.E2E_MAX_NAV_MS || 8_000);

// Meldungen, die nicht von unserer App kommen (z. B. Browser-Erweiterungen), hier ergänzen.
const IGNORED = [/Download the React DevTools/i];

type Problems = { list: string[] };

// Jeder Test sammelt Konsolenfehler, Skriptfehler und Serverfehler (5xx) der eigenen Seite und schlägt am Ende fehl, wenn welche auftraten.
export const test = base.extend<{ problems: Problems }>({
  problems: [async ({ page, baseURL }, use) => {
    const problems: Problems = { list: [] };
    const origin = baseURL ? new URL(baseURL).origin : '';
    page.on('console', msg => {
      if (msg.type() !== 'error') return;
      const text = msg.text();
      if (IGNORED.some(r => r.test(text))) return;
      // Bei „Failed to load resource“ steht die Adresse nicht im Text, sondern nur am Ort der Meldung.
      problems.list.push(`console: ${text} ${msg.location().url} (${page.url()})`);
    });
    page.on('pageerror', err => problems.list.push(`pageerror: ${err.message} (${page.url()})`));
    page.on('response', res => {
      if (res.status() >= 500 && res.url().startsWith(origin)) problems.list.push(`HTTP ${res.status()}: ${res.url()}`);
    });
    await use(problems);
    expect(problems.list, 'Console errors, page errors or 5xx responses').toEqual([]);
  }, { auto: true }],
});

export { expect };

export const main = (page: Page) => page.locator('main.content');
export const nav = (page: Page) => page.getByRole('navigation', { name: 'Main navigation' });
/** Zahl aus einem Text wie „$1,250“ oder „All 23“; ohne Ziffern 0. */
export const num = (text: string) => Number(text.replace(/[^\d.]/g, '')) || 0;
/** Kalendertag in Berlin, verschoben um `days`. */
export const berlinDay = (days = 0) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });

/** Fehlende Daten sind live ein Grund zum Überspringen, mit den festen Testdaten aber ein Fehler. */
export function needs(ok: boolean, what: string) {
  if (mock) expect(ok, `test data must contain ${what}`).toBe(true);
  else test.skip(!ok, `no ${what}`);
}

/** Zweite Person in einem eigenen Browser-Kontext anmelden. */
export async function signIn(browser: Browser, login: string, password = process.env.E2E_PASSWORD!) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, locale: 'en-GB', timezoneId: 'Europe/Berlin' });
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByLabel('Email or username').fill(login);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(url => !url.pathname.startsWith('/login'));
  return { page, close: () => context.close() };
}

function note(label: string, ms: number) {
  test.info().annotations.push({ type: 'timing', description: `${label}: ${ms} ms` });
  console.log(`  ⏱  ${label.padEnd(48)} ${String(ms).padStart(6)} ms`);
}

/** Wartet, bis ein Filterwechsel (Transition mit Ladebalken) fertig ist. */
export async function settled(page: Page) {
  await expect(page.locator('main.content')).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByRole('progressbar', { name: 'Loading' })).toHaveCount(0);
}

/** Ruft eine Seite frisch auf, misst die Ladezeit und prüft auf kaputte Werte. */
export async function visit(page: Page, path: string) {
  const start = Date.now();
  await page.goto(path, { waitUntil: 'load' });
  await settled(page);
  // Erst zählen, wenn die Seite statt des Lade-Skeletts da ist.
  await expect(page.locator('main.content h1').first()).toBeVisible();
  const ms = Date.now() - start;
  note(`load ${path}`, ms);
  expect(ms, `${path} took too long`).toBeLessThan(MAX_LOAD_MS);
  await noBrokenValues(page);
}

/** Klickt einen Link innerhalb der App und wartet auf die neue URL. */
export async function clickAndWait(page: Page, link: Locator, label: string) {
  const href = await link.getAttribute('href');
  expect(href, `${label} has no href`).toBeTruthy();
  const target = new URL(href!, page.url()).toString();
  const start = Date.now();
  await link.click();
  await page.waitForURL(target);
  await settled(page);
  const ms = Date.now() - start;
  note(label, ms);
  expect(ms, `${label} took too long`).toBeLessThan(MAX_NAV_MS);
  await noBrokenValues(page);
}

/** Fehlende Daten sollen als „—“ erscheinen, nie als NaN/undefined/Invalid Date. */
export async function noBrokenValues(page: Page) {
  const text = await page.locator('main.content').innerText();
  for (const bad of ['NaN', 'undefined', 'Invalid Date', '[object Object]']) {
    expect(text, `"${bad}" shown on ${page.url()}`).not.toContain(bad);
  }
}
