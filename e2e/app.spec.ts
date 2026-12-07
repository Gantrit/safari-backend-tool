import { test, expect, hasLogin, visit, clickAndWait, settled, MAX_NAV_MS } from './fixtures';
import type { Page } from '@playwright/test';

// Klickt angemeldet durch alle Seiten, Filter, Kalender und Buttons.
test.skip(!hasLogin, 'E2E_EMAIL / E2E_PASSWORD not set');

const PAGES = [
  { path: '/insights', nav: 'Insights', refresh: true },
  { path: '/alerts', nav: 'Alerts', refresh: true },
  { path: '/fans', nav: 'Fan Priority', refresh: true },
  { path: '/notes', nav: 'Notes', refresh: true },
  { path: '/messages', nav: 'Mass Messages', refresh: true },
  { path: '/revenue', nav: 'Revenue & Conversion', refresh: true },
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
      // Filter der Fan-Liste liegen in einem zugeklappten <details>: vorher aufklappen.
      await page.evaluate(() => document.querySelectorAll('main details').forEach(d => { (d as HTMLDetailsElement).open = true; }));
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
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: p.nav, exact: true })).toHaveAttribute('aria-current', 'page');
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
    await clickAndWait(page, nav.getByRole('link', { name: p.nav, exact: true }), `sidebar → ${p.nav}`);
    await expect(nav.getByRole('link', { name: p.nav, exact: true })).toHaveAttribute('aria-current', 'page');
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

test('New Subs: notes open, chat link is copied for OnlyMonsters', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL!).origin });
  await visit(page, '/subs?range=7d&status=all');
  const notes = main(page).getByRole('button', { name: 'Notes', exact: true });
  if (await notes.count()) {
    await notes.first().click();
    const box = main(page).locator('.notes').first();
    await expect(box.locator('button[aria-expanded]')).toHaveAttribute('aria-expanded', 'true', { timeout: 20_000 });
    await box.getByRole('button', { name: 'Hide notes' }).click();
    await expect(box.getByRole('button', { name: 'Notes', exact: true })).toBeVisible();
  } else {
    test.info().annotations.push({ type: 'note', description: 'No subs in the last 7 days: notes and chat links not tested' });
    return;
  }
  // Hauptbutton: Chat-Link kopieren (OnlyMonsters hat keinen Deep Link), daneben ↗ für den Browser.
  const copy = main(page).getByRole('button', { name: 'Copy chat link' }).first();
  await copy.click();
  await expect(main(page).getByRole('button', { name: '✓ Copied' }).first()).toBeVisible();
  await expect(main(page).getByRole('status').filter({ hasText: 'Ctrl+L' }).first()).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^https:\/\/onlyfans\.com\/my\/chats\/chat\/\d+$/);
  const users = main(page).getByRole('button', { name: 'Copy @username' });
  if (await users.count()) {
    await users.first().click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^@\S+$/);
  }
  const external = main(page).getByRole('link', { name: 'Open in browser' });
  for (let i = 0; i < Math.min(await external.count(), 5); i++) {
    await expect(external.nth(i)).toHaveAttribute('href', /^https:\/\//);
    await expect(external.nth(i)).toHaveAttribute('target', '_blank');
  }
});

test('Notes: AI summaries and OnlyMonsters notes, search, AI button', async ({ page }) => {
  await visit(page, '/notes?range=30d&view=all');
  const rows = main(page).locator('tbody tr');
  await expect(rows.first()).toBeVisible();
  if (process.env.E2E_MOCK === '1') {
    // Drei Testnotizen plus OM-Notizen, die andere Tests beim Öffnen von „Notes“ schon gesammelt haben.
    expect(await rows.count()).toBeGreaterThanOrEqual(3);
    await expect(main(page)).toContainText('Birthday 12.01.');
    await expect(main(page).locator('.ai-fields').first()).toContainText('Nurse');
    // Leere KI-Felder als Strich, nie leer.
    await expect(main(page).locator('.ai-fields dd.muted').first()).toHaveText('—');
    const search = main(page).getByRole('searchbox', { name: 'Search notes' });
    await search.fill('night');
    await main(page).getByRole('button', { name: 'Search' }).click();
    await page.waitForURL(url => url.searchParams.get('q') === 'night');
    await settled(page);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('night shifts');
    await expect(main(page).getByRole('searchbox', { name: 'Search notes' })).toHaveValue('night');
  }
  // Ohne Anthropic-Key (Mock) gibt es keinen KI-Button, nur den Hinweis für den Admin.
  if (process.env.E2E_MOCK === '1') {
    await expect(main(page).locator('.notice')).toContainText('ANTHROPIC_API_KEY');
    await visit(page, '/fans');
    await expect(main(page).getByTestId('ai-summary')).toHaveCount(0);
  }
});

test('Overview → creator → New Subs fan list of that creator', async ({ page }) => {
  await visit(page, '/?range=7d');
  const rows = main(page).locator('tbody tr').filter({ has: page.locator('a[href^="/subs"]') });
  const n = await rows.count();
  test.skip(n === 0, 'no creators on Overview');
  for (let i = 0; i < n; i++) {
    await visit(page, '/?range=7d');
    const row = main(page).locator('tbody tr').filter({ has: page.locator('a[href^="/subs"]') }).nth(i);
    const name = (await row.locator('td').first().locator('strong').innerText()).trim();
    const newSubs = Number((await row.locator('td').nth(1).innerText()).replace(/\D/g, ''));
    const link = row.locator('a[href^="/subs"]');
    await expect(link).toHaveAttribute('href', /creator=\d+.*status=open.*#fans$/);
    await clickAndWait(page, link, `overview → subs of ${name}`);
    const list = main(page).locator('details#fans');
    await expect(list).toHaveAttribute('open', '');
    // Nur dieser Creator in der Liste, Zähler „All new subs“ = Zahl auf der Overview.
    const heads = list.locator('tr.creator-row');
    if (await heads.count()) {
      await expect(heads).toHaveCount(1);
      await expect(heads.first()).toContainText(name);
    }
    const all = list.locator('.fan-step a', { hasText: /^All new subs \d+/ });
    expect(Number((await all.innerText()).replace(/\D/g, '')), `${name}: list total = overview new subs`).toBe(newSubs);
    await expect(list.locator('.fan-step a[aria-current="true"]', { hasText: /^Open \d+/ })).toHaveCount(1);
  }
});

test('Fan list: creator first, then new/returning, then status', async ({ page }) => {
  await visit(page, '/subs?range=7d&status=all');
  const list = main(page).locator('details#fans');
  await expect(list.locator('.step-label')).toHaveText(['1 · Creator', '2 · New / returning', '3 · Status']);
  const creatorLinks = list.locator('.fan-step').first().locator('a');
  const total = Number((await creatorLinks.first().innerText()).match(/\d+/)![0]);
  const n = await creatorLinks.count();
  let sum = 0;
  for (let i = 1; i < n; i++) {
    const link = list.locator('.fan-step').first().locator('a').nth(i);
    const label = (await link.innerText()).trim();
    const count = Number(label.match(/(\d+)/)![1]);
    sum += count;
    await clickAndWait(page, link, `fan list creator "${label}"`);
    await expect(list.locator('.fan-step').first().locator('a').nth(i)).toHaveAttribute('aria-current', 'true');
    // Filter bleiben beim Creator: Status „All“ zeigt genau dessen Subs.
    if (count <= 300) await expect(list.locator('tr.fan-row')).toHaveCount(count);
    await expect(list.locator('tr.creator-row')).toHaveCount(count ? 1 : 0);
    // Statusfilter innerhalb des Creators addieren sich.
    const st = async (re: RegExp) => Number((await list.locator('.fan-step').nth(2).locator('a', { hasText: re }).innerText()).replace(/\D/g, ''));
    expect((await st(/^Open \d+/)) + (await st(/^Replied \d+/)), `${label}: open + replied = all`).toBe(await st(/^All \d+/));
  }
  expect(sum, 'creator chips add up to all creators').toBe(total);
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
  await expect(rangeBox(page).locator('.segmented > a')).toHaveCount(3);
  const labels = (await rangeBox(page).locator('.segmented > a, .segmented > button').allInnerTexts()).map(s => s.replace('▾', '').trim());
  expect(labels).toEqual(['Today', 'Yesterday', '7 days', 'More']);
});

test('New Subs: breakdown and fan list add up', async ({ page }) => {
  await visit(page, '/subs?range=7d&status=all');
  const total = Number((await main(page).locator('.breakdown-total strong').innerText()).replace(/\D/g, ''));
  const groups = await main(page).locator('.group-head .big').allInnerTexts();
  expect(groups).toHaveLength(2);
  expect(groups.reduce((s, g) => s + Number(g.replace(/\D/g, '')), 0), 'first-time + returning = new subs').toBe(total);
  const allFilter = main(page).locator('.fan-step a', { hasText: /^All new subs \d+/ });
  expect(Number((await allFilter.innerText()).replace(/\D/g, ''))).toBe(total);
  if (total <= 300) await expect(main(page).locator('details tbody tr.fan-row')).toHaveCount(total);
});

test('New Subs by creator: replied as "x of y", no separate returning column', async ({ page }) => {
  await visit(page, '/subs?range=7d');
  const table = main(page).locator('section.card', { has: page.getByRole('heading', { name: 'By creator' }) }).locator('table');
  const head = table.locator('thead');
  await expect(head.getByRole('columnheader', { name: 'Returning', exact: true })).toHaveCount(0);
  await expect(head.getByRole('columnheader', { name: 'First-time', exact: true })).toHaveCount(0);
  await expect(head.getByRole('columnheader', { name: 'First-time replied', exact: true })).toHaveCount(1);
  await expect(head.getByRole('columnheader', { name: 'Returning replied', exact: true })).toHaveCount(1);
  for (const row of await table.locator('tbody tr').all()) {
    const subs = Number((await row.locator('td').nth(1).innerText()).replace(/\D/g, ''));
    const types = await Promise.all([2, 3, 4].map(async i => Number((await row.locator('td').nth(i).innerText()).replace(/\D/g, ''))));
    expect(types.reduce((a, b) => a + b, 0), 'paid + free + trial = new subs').toBe(subs);
    const groups = await row.locator('td[data-replied]').evaluateAll(els => els.map(e => Number(e.getAttribute('data-replied')!.split('/')[1])));
    expect(groups.reduce((a, b) => a + b, 0), 'first-time + returning = new subs').toBe(subs);
    await expect(row.locator('td[data-replied]').first()).toContainText(/\d+ of \d+/);
  }
});

test('Insights: by day, only mass messages, fans and revenue', async ({ page }) => {
  await visit(page, '/insights');
  const days = main(page).locator('.day-strip a');
  await expect(days).toHaveCount(7);
  await expect(days.first()).toHaveText('Today');
  await expect(days.first()).toHaveAttribute('aria-current', 'true');
  await expect(main(page).locator('section[data-area]')).toHaveCount(3);
  for (const area of ['messages', 'fans', 'revenue']) await expect(main(page).locator(`section[data-area="${area}"]`)).toBeVisible();
  await clickAndWait(page, days.nth(1), 'insights → yesterday');
  await expect(page).toHaveURL(/range=yesterday/);
  await expect(main(page).locator('.day-strip a').nth(1)).toHaveAttribute('aria-current', 'true');
  await clickAndWait(page, main(page).locator('.day-strip a').nth(3), 'insights → single day');
  await expect(page).toHaveURL(/range=custom&from=(\d{4}-\d{2}-\d{2})&to=\1/);
});

test('Insights: findings with plain-English action and working links', async ({ page }) => {
  await visit(page, '/insights?range=7d');
  const findings = main(page).locator('.finding');
  const n = await findings.count();
  test.skip(n === 0, 'no findings for this range');
  await expect(findings.first().locator('.pill')).toHaveText(/Under target|Check|On target/);
  await expect(findings.first().locator('p')).not.toBeEmpty();
  const link = findings.first().getByRole('link', { name: /Open/ });
  await clickAndWait(page, link, 'insights → first finding');
  await expect(page).not.toHaveURL(/\/insights/);
});

test('Alerts: one to-do list with a next step per fan, type filters, no notes section', async ({ page }) => {
  await visit(page, '/alerts?range=7d');
  await expect(main(page).locator('section#todo')).toBeVisible();
  await expect(main(page).locator('#summary .summary-line')).toContainText('new subs');
  await expect(main(page).locator('section#notes')).toHaveCount(0);
  await expect(main(page).getByText('Notes incomplete')).toHaveCount(0);
  const chips = main(page).locator('#todo .segmented a');
  for (const label of ['All', 'Reply', 'Welcome', 'Follow-up', 'Big spenders']) await expect(chips.filter({ hasText: new RegExp(`^${label}`) })).toHaveCount(1);
  if (process.env.E2E_MOCK === '1') {
    // Testdaten: Fan 5002 wartet 12 Min. (rot), 5003 nach einem PPV 7 Min.; 5030 wurde beantwortet.
    await expect(main(page).locator('#todo tr[data-alert="fan_waiting"]')).toHaveCount(1);
    await expect(main(page).locator('#todo tr[data-alert="ppv_waiting"]')).toHaveCount(1);
    await expect(main(page).locator('#todo tr[data-alert="fan_waiting"] .pill')).toHaveText('Reply now');
    await expect(main(page).locator('#todo').getByRole('button', { name: 'Copy chat link' }).first()).toBeVisible();
    await clickAndWait(page, chips.filter({ hasText: /^Big spenders/ }), 'alerts → big spenders');
    await expect(page).toHaveURL(/type=whales/);
    await expect(main(page).locator('#todo tbody tr')).toHaveCount(1);
    await expect(main(page).locator('#todo tbody tr[data-type="whales"] .pill')).toHaveText('Send a PPV offer');
    await clickAndWait(page, chips.filter({ hasText: /^Reply/ }), 'alerts → reply');
    await expect(main(page).locator('#todo tbody tr:not([data-type="reply"])')).toHaveCount(0);
    await expect(main(page).locator('#todo tbody tr').first()).toHaveAttribute('data-alert', 'fan_waiting');
  } else {
    await clickAndWait(page, chips.filter({ hasText: /^Reply/ }), 'alerts → reply');
    await expect(page).toHaveURL(/type=reply/);
  }
});

test('Fan Priority: waiting fans first, list and spender filters narrow the list', async ({ page }) => {
  await visit(page, '/fans');
  const head = main(page).locator('table thead');
  for (const col of ['Spender', 'Last chat', 'Last active', 'Subscribed since']) await expect(head.getByRole('columnheader', { name: col, exact: true })).toHaveCount(1);
  await expect(head.getByRole('columnheader', { name: 'Now', exact: true })).toHaveCount(0);
  const rows = main(page).locator('tbody tr[data-segment]');
  const spender = main(page).locator('[data-step="spender"] .segmented a');
  const list = main(page).locator('[data-step="list"] .segmented a');
  if (process.env.E2E_MOCK === '1') {
    await expect(rows.first().locator('.pill.level-bad')).toContainText('waiting');
    await clickAndWait(page, list.filter({ hasText: /^Waiting/ }), 'fans → waiting');
    await expect(main(page).locator('tbody tr[data-segment]')).toHaveCount(2);
    await expect(main(page).locator('tbody tr[data-segment]:not([data-waiting])')).toHaveCount(0);
    await clickAndWait(page, list.filter({ hasText: /^Priority$/ }), 'fans → priority');
    await clickAndWait(page, spender.filter({ hasText: /^Whales/ }), 'fans → whales');
    await expect(main(page).locator('tbody tr[data-segment]')).toHaveCount(1);
    await expect(main(page).locator('tbody tr[data-segment="whale"]')).toHaveCount(1);
    await clickAndWait(page, list.filter({ hasText: 'Big spenders without PPV' }), 'fans → no PPV');
    await expect(main(page).locator('tbody tr[data-segment]')).toHaveCount(1);
    await clickAndWait(page, spender.filter({ hasText: /^All spenders/ }), 'fans → all spenders');
    await clickAndWait(page, list.filter({ hasText: /^Priority$/ }), 'fans → priority');
  }
  // Last chat ist nie ein Strich: kurzes Alter (2d, 1w, 1mo), „never wrote“ oder kurz „checking…“.
  const lastChat = main(page).locator('tbody td[data-col="last-chat"]');
  for (const text of await lastChat.allInnerTexts()) expect(text.split('\n').at(-1)).toMatch(/^(\d+(m|h|d|w|mo|y)\+?|never wrote|checking…)$/);
  await clickAndWait(page, spender.filter({ hasText: /^Buyers/ }), 'fans → buyers');
  const n = await main(page).locator('tbody tr[data-segment]').count();
  if (n) await expect(main(page).locator('tbody tr[data-segment]:not([data-segment="buyer"])')).toHaveCount(0);
});

test('Mass Messages: sort options re-order the ranking', async ({ page }) => {
  await visit(page, '/messages?range=7d');
  const rows = main(page).locator('section.card').first().locator('tbody tr');
  test.skip((await rows.count()) < 2, 'fewer than 2 mass messages');
  const revenue = async () => (await rows.locator('td:nth-child(10)').allInnerTexts()).map(v => Number(v.replace(/[^\d.]/g, '')) || 0);
  const best = await revenue();
  expect(best, 'sorted by revenue').toEqual([...best].sort((a, b) => b - a));
  await clickAndWait(page, main(page).locator('.segmented a', { hasText: 'Weakest' }), 'messages → weakest');
  const worst = await revenue();
  expect(worst, 'weakest first').toEqual([...worst].sort((a, b) => a - b));
});

test('Revenue: sources add up to the total, cohorts per week', async ({ page }) => {
  await visit(page, '/revenue?range=7d');
  await expect(main(page).locator('#newsubs')).toBeVisible();
  await expect(main(page).locator('#cohorts table')).toBeVisible();
  const rows = main(page).locator('.two-col .card').first().locator('tbody tr');
  const n = await rows.count();
  const money = (s: string) => Number(s.replace(/[^\d.]/g, '')) || 0;
  let sum = 0;
  for (let i = 0; i < n - 1; i++) sum += money(await rows.nth(i).locator('td').nth(1).innerText());
  const total = money(await rows.nth(n - 1).locator('td').nth(1).innerText());
  expect(Math.abs(sum - total), 'sources = total (rounding)').toBeLessThanOrEqual(n);
});

test('Chatters: chatter insights below the per-chatter table', async ({ page }) => {
  await visit(page, '/chatter?range=7d');
  const box = main(page).locator('#chatter-insights');
  await expect(box).toBeVisible();
  await expect(box.locator('h2')).toContainText('Chatter insights');
  if (process.env.E2E_MOCK === '1') await expect(box.locator('.finding')).not.toHaveCount(0);
  const order = await main(page).locator('section.card').evaluateAll(els => els.map(e => e.id || e.querySelector('h2')?.textContent || ''));
  expect(order.at(-1), 'insights come last').toBe('chatter-insights');
});

test('Chatters: column picker hides and restores columns, choice survives reload', async ({ page }) => {
  await visit(page, '/chatter?range=7d');
  const table = main(page).locator('section.card table').last();
  test.skip((await table.locator('tbody tr').count()) === 0, 'no chatter data');
  const picker = main(page).getByRole('button', { name: /^Columns/ });
  const before = await table.locator('thead th').count();
  await picker.click();
  const box = main(page).getByRole('dialog', { name: 'Columns' });
  await box.getByLabel('Messages', { exact: true }).uncheck();
  await box.getByLabel('AI messages').check();
  await expect(table.locator('thead th')).toHaveCount(before);
  await expect(table.locator('thead th', { hasText: 'AI messages' })).toHaveCount(1);
  await page.reload();
  await settled(page);
  await expect(main(page).locator('section.card table').last().locator('thead th', { hasText: 'AI messages' })).toHaveCount(1);
  await main(page).getByRole('button', { name: /^Columns/ }).click();
  await main(page).getByRole('dialog', { name: 'Columns' }).getByRole('button', { name: 'Default columns' }).click();
  await expect(main(page).getByRole('dialog', { name: 'Columns' })).toHaveCount(0);
  await expect(main(page).locator('section.card table').last().locator('thead th', { hasText: 'AI messages' })).toHaveCount(0);
  // Sortieren per Klick auf die Spaltenüberschrift
  await main(page).locator('section.card table').last().getByRole('button', { name: /^Avg response/ }).click();
  await expect(main(page).locator('section.card table').last().getByRole('button', { name: /^Avg response ↓/ })).toBeVisible();
});
