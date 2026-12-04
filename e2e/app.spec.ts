import { test, expect, hasLogin, visit, clickAndWait, settled, MAX_NAV_MS } from './fixtures';
import type { Page } from '@playwright/test';

// Klickt angemeldet durch alle Seiten, Filter, Kalender und Buttons.
test.skip(!hasLogin, 'E2E_EMAIL / E2E_PASSWORD not set');

const PAGES = [
  { path: '/', nav: 'Overview', refresh: true },
  { path: '/subs', nav: 'New Subs', refresh: true },
  { path: '/welcome', nav: 'Welcome Messages', refresh: true },
  { path: '/chatter', nav: 'Chatters', refresh: true },
  { path: '/traffic', nav: 'Social Media', refresh: false },
];

const main = (page: Page) => page.locator('main.content');
const rangeBox = (page: Page) => main(page).locator('.range');

/** Alle Filterleisten außer dem Kalender (Creator, Status). */
async function clickAllFilters(page: Page, path: string) {
  const bars = main(page).locator('.segmented').filter({ hasNot: page.locator('button') });
  const barCount = await bars.count();
  for (let b = 0; b < barCount; b++) {
    const links = bars.nth(b).locator('a');
    const n = await links.count();
    for (let i = 0; i < n; i++) {
      const link = bars.nth(b).locator('a').nth(i);
      const label = (await link.innerText()).trim();
      await clickAndWait(page, link, `${path} filter "${label}"`);
      await expect(bars.nth(b).locator('a').nth(i)).toHaveAttribute('aria-current', 'true');
    }
  }
}

/** Kalender: Schnellwahl, alle Einträge im Menü, eigener Zeitraum. */
async function clickAllRanges(page: Page, path: string) {
  const quick = rangeBox(page).locator('.segmented a');
  const quickCount = await quick.count();
  for (let i = 0; i < quickCount; i++) {
    const link = rangeBox(page).locator('.segmented a').nth(i);
    await clickAndWait(page, link, `${path} range "${(await link.innerText()).trim()}"`);
  }

  const moreButton = () => rangeBox(page).locator('.segmented button');
  await moreButton().click();
  const itemCount = await rangeBox(page).locator('.range-item').count();
  expect(itemCount, 'range menu entries').toBeGreaterThan(3);
  await page.keyboard.press('Escape');
  await expect(rangeBox(page).getByRole('dialog')).toHaveCount(0);

  for (let i = 0; i < itemCount; i++) {
    await moreButton().click();
    const item = rangeBox(page).locator('.range-item').nth(i);
    const label = (await item.innerText()).trim();
    await clickAndWait(page, item, `${path} range menu "${label}"`);
    await expect(rangeBox(page).locator('.range-span')).not.toBeEmpty();
  }

  // Eigener Zeitraum: die letzten 3 Tage (Berliner Kalendertag).
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });
  const from = new Date(Date.parse(`${today}T12:00:00Z`) - 2 * 86_400_000).toISOString().slice(0, 10);
  await moreButton().click();
  const dialog = rangeBox(page).getByRole('dialog', { name: 'Custom range' });
  await dialog.getByLabel('From').fill(from);
  await dialog.getByLabel('To').fill(today);
  const start = Date.now();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await page.waitForURL(url => url.searchParams.get('range') === 'custom' && url.searchParams.get('from') === from && url.searchParams.get('to') === today);
  await settled(page);
  expect(Date.now() - start, `${path} custom range took too long`).toBeLessThan(MAX_NAV_MS);
}

for (const p of PAGES) {
  test(`${p.nav}: filters and calendar`, async ({ page }) => {
    await visit(page, p.path);
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: p.nav })).toHaveAttribute('aria-current', 'page');
    await expect(rangeBox(page)).toBeVisible();
    await expect(main(page).getByRole('button', { name: 'Refresh now' })).toHaveCount(p.refresh ? 1 : 0);
    await clickAllFilters(page, p.path);
    await clickAllRanges(page, p.path);
  });
}

test('sidebar navigation reaches every page', async ({ page }) => {
  await visit(page, '/');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  for (const p of [...PAGES.slice(1), PAGES[0]]) {
    await clickAndWait(page, nav.getByRole('link', { name: p.nav }), `sidebar → ${p.nav}`);
    await expect(nav.getByRole('link', { name: p.nav })).toHaveAttribute('aria-current', 'page');
  }
  const tracker = nav.getByRole('link', { name: /Social Tracker/ });
  await expect(tracker).toHaveAttribute('target', '_blank');
  await expect(tracker).toHaveAttribute('href', /^https:\/\//);
});

test('in-page links on Overview and Welcome work', async ({ page }) => {
  await visit(page, '/');
  const subsLinks = main(page).locator('a[href^="/subs"]');
  if (await subsLinks.count()) await clickAndWait(page, subsLinks.first(), 'overview → subs of creator');
  await visit(page, '/');
  const welcomeLink = main(page).locator('a[href^="/welcome"]');
  if (await welcomeLink.count()) await clickAndWait(page, welcomeLink.first(), 'overview → welcome');
});

test('New Subs: notes open and chat links point to OnlyMonsters', async ({ page }) => {
  await visit(page, '/subs?range=7d&status=all');
  const notes = main(page).getByRole('button', { name: 'Notes', exact: true });
  if (await notes.count()) {
    await notes.first().click();
    const box = main(page).locator('.notes').first();
    await expect(box.getByRole('button')).toHaveAttribute('aria-expanded', 'true', { timeout: 20_000 });
    await box.getByRole('button', { name: 'Hide notes' }).click();
    await expect(box.getByRole('button', { name: 'Notes', exact: true })).toBeVisible();
  } else {
    test.info().annotations.push({ type: 'note', description: 'No subs in the last 7 days: notes not tested' });
  }
  const chats = main(page).getByRole('link', { name: 'Open chat' });
  for (let i = 0; i < Math.min(await chats.count(), 5); i++) {
    await expect(chats.nth(i)).toHaveAttribute('href', /^https:\/\//);
    await expect(chats.nth(i)).toHaveAttribute('target', '_blank');
  }
});

// Holt echte Daten von OnlyMonsters; nur mit E2E_REFRESH=1, damit nicht jeder Lauf die API belastet.
test('Refresh now updates the dashboard', async ({ page }) => {
  test.skip(process.env.E2E_REFRESH !== '1', 'set E2E_REFRESH=1 to test the refresh button');
  await visit(page, '/');
  const button = main(page).getByRole('button', { name: 'Refresh now' });
  const start = Date.now();
  await button.click();
  await expect(main(page).getByRole('button', { name: 'Loading from OnlyMonsters…' })).toBeDisabled();
  const status = main(page).locator('.refresh [role="status"]');
  await expect(status).toHaveText(/^Updated(\.|$)/, { timeout: 150_000 });
  await expect(button).toBeEnabled();
  const ms = Date.now() - start;
  test.info().annotations.push({ type: 'timing', description: `refresh: ${ms} ms` });
  console.log(`  ⏱  ${'refresh (OnlyMonsters sync)'.padEnd(48)} ${String(ms).padStart(6)} ms`);
  await settled(page);
});

test('calendar quick bar is Today, Yesterday, 7 days, More', async ({ page }) => {
  await visit(page, '/subs');
  const labels = (await rangeBox(page).locator('.segmented > a, .segmented > button').allInnerTexts()).map(s => s.replace('▾', '').trim());
  expect(labels).toEqual(['Today', 'Yesterday', '7 days', 'More']);
});

test('New Subs: breakdown and fan list add up', async ({ page }) => {
  await visit(page, '/subs?range=7d&status=all');
  const total = Number((await main(page).locator('.breakdown-total strong').innerText()).replace(/\D/g, ''));
  const groups = await main(page).locator('.group-head .big').allInnerTexts();
  expect(groups).toHaveLength(2);
  expect(groups.reduce((s, g) => s + Number(g.replace(/\D/g, '')), 0), 'first-time + returning = new subs').toBe(total);
  const allFilter = main(page).locator('.filters a', { hasText: /^All new subs \d+/ });
  expect(Number((await allFilter.innerText()).replace(/\D/g, ''))).toBe(total);
  if (total <= 300) await expect(main(page).locator('details tbody tr')).toHaveCount(total);
});
