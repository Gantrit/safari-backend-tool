import { test as base, expect, type Locator, type Page } from '@playwright/test';

export const hasLogin = Boolean(process.env.E2E_EMAIL && process.env.E2E_PASSWORD);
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
      problems.list.push(`console: ${text} (${page.url()})`);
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
