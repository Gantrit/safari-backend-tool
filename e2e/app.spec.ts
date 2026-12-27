import { test, expect, hasLogin, visit, clickAndWait, settled, MAX_NAV_MS } from './fixtures';
import type { Page } from '@playwright/test';

// Klickt angemeldet durch alle Seiten, Filter, Kalender und Buttons.
test.skip(!hasLogin, 'E2E_EMAIL / E2E_PASSWORD not set');

const PAGES = [
  { path: '/insights', nav: 'Insights', refresh: true },
  { path: '/alerts', nav: 'Alerts', refresh: true },
  { path: '/shift-reports', nav: 'Shift Reports', refresh: false },
  { path: '/spenders', nav: 'Top Spenders', refresh: true },
  { path: '/fans', nav: 'Fan Priority', refresh: true },
  { path: '/notes', nav: 'Notes', refresh: true },
  { path: '/creators', nav: 'Creators', refresh: true },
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

test('Top Spenders: who spent most per creator and whether the notes are complete', async ({ page }) => {
  await visit(page, '/spenders');
  await expect(main(page).getByRole('heading', { name: 'Top Spenders', level: 1 })).toBeVisible();
  await expect(main(page).locator('#per-creator')).toBeVisible();
  await expect(main(page).locator('[data-kpi="notes-complete"]')).toBeVisible();
  const chips = main(page).locator('.filters .segmented').nth(1).locator('a');
  await expect(chips.filter({ hasText: /^Notes to do/ })).toHaveCount(1);
  if (process.env.E2E_MOCK === '1') {
    // Testdaten: 6001 hat heute $150 ausgegeben, nur Name und Alter in den Notizen; letzter Chatter C2. 6002 ($40) vollständig.
    const big = main(page).locator('#spenders tbody tr', { hasText: 'Big Tipper' });
    await expect(big).toHaveAttribute('data-status', 'missing');
    await expect(big).toContainText('Missing: Location, Likes, Preferences, Job, Relationship');
    await expect(big).toContainText('C2');
    await expect(main(page).locator('#per-creator tr[data-creator="101"]')).toContainText('Big Tipper');
    await expect(main(page).locator('#per-creator tr[data-creator="101"] [data-notes]')).toHaveText('Incomplete');
    await expect(main(page).locator('#spenders tbody tr', { hasText: '@notesdone' })).toHaveAttribute('data-status', 'ok');
    // Größter Spender steht oben.
    await expect(main(page).locator('#spenders tbody tr').first()).toContainText('Big Tipper');
    await clickAndWait(page, chips.filter({ hasText: /^Notes to do/ }), 'spenders → notes to do');
    await expect(page).toHaveURL(/notes=missing/);
    await expect(main(page).locator('#spenders tbody tr[data-status="ok"]')).toHaveCount(0);
    await expect(main(page).locator('#spenders tbody tr', { hasText: 'Big Tipper' })).toHaveCount(1);
    // Notizen aufklappen (OnlyMonsters-Notizen des Fans).
    await main(page).locator('#spenders tbody tr', { hasText: 'Big Tipper' }).getByRole('button', { name: 'Notes', exact: true }).click();
    await expect(main(page).locator('#spenders .notes').first()).toContainText('Feet, gym pics');
  }
});

test('Alerts: one to-do list with a next step per fan, type filters, no notes section', async ({ page }) => {
  await visit(page, '/alerts?range=7d');
  await expect(main(page).locator('section#todo')).toBeVisible();
  await expect(main(page).locator('#summary .summary-line')).toContainText('new subs');
  await expect(main(page).locator('section#notes')).toHaveCount(0);
  await expect(main(page).getByText('Notes incomplete')).toHaveCount(0);
  const chips = main(page).locator('#todo .segmented a');
  for (const label of ['All', 'Reply', 'Welcome', 'Follow-up', 'Big spenders', 'Notes']) await expect(chips.filter({ hasText: new RegExp(`^${label}`) })).toHaveCount(1);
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
    // Notizen: 6001 hat $150 ausgegeben, Pflichtfelder fehlen; zuständig ist der letzte Chatter.
    await clickAndWait(page, chips.filter({ hasText: /^Notes/ }), 'alerts → notes');
    await expect(page).toHaveURL(/type=notes/);
    const n = main(page).locator('#todo tbody tr', { hasText: 'Big Tipper' });
    await expect(n.locator('.pill')).toHaveText('Fill in notes');
    await expect(n).toContainText('Location');
    await expect(n).toContainText('last chatter C2');
    await expect(main(page).locator('#todo tbody tr', { hasText: '@notesdone' })).toHaveCount(0);
    await clickAndWait(page, chips.filter({ hasText: /^Reply/ }), 'alerts → reply');
    await expect(main(page).locator('#todo tbody tr:not([data-type="reply"])')).toHaveCount(0);
    await expect(main(page).locator('#todo tbody tr').first()).toHaveAttribute('data-alert', 'fan_waiting');
  } else {
    await clickAndWait(page, chips.filter({ hasText: /^Reply/ }), 'alerts → reply');
    await expect(page).toHaveURL(/type=reply/);
  }
});

test('Fan names: the name given by the chatters is shown, missing names load in the background', async ({ page, request }) => {
  test.skip(process.env.E2E_MOCK !== '1', 'needs the mock data');
  // 5002 hat Name und Username: der vergebene Name steht vorn, der Username klein darunter.
  await visit(page, '/alerts?type=reply');
  const row = main(page).locator('tbody tr').filter({ hasText: 'VIP 5002' });
  await expect(row.locator('strong').first()).toHaveText('VIP 5002');
  await expect(row).toContainText('@fan5002');
  // 5001 hat noch keinen Namen: der Aufruf holt ihn im Hintergrund, ein späterer zeigt ihn.
  await expect(async () => {
    await visit(page, '/subs?range=7d&status=all');
    await expect(main(page).locator('.fan-table')).toContainText('Nick 5001', { timeout: 1000 });
  }).toPass({ timeout: 90_000 });
  // Der Cron ist ohne Secret gesperrt und füllt mit Secret die übrigen Fans.
  expect((await request.get('/api/cron/fan-names')).status()).toBe(401);
  const run = await request.get('/api/cron/fan-names', { headers: { authorization: 'Bearer mock' }, timeout: 150_000 });
  expect(run.status()).toBe(200);
  const accounts = Object.values((await run.json()).accounts) as { open: number; errors: string[] }[];
  expect(accounts.length).toBe(3);
  for (const a of accounts) expect(a).toMatchObject({ open: 0, errors: [] });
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

// ---------- Creator-Tab und MM-Plan (Tan 15.12.) ----------
const mock = process.env.E2E_MOCK === '1';
const money = (s: string) => Number(s.replace(/[^\d.]/g, '')) || 0;

test('Creators: one card per active creator, fans from high to low spender, filters', async ({ page }) => {
  await visit(page, '/creators');
  const cards = main(page).locator('a.creator-card');
  expect(await cards.count(), 'creator cards').toBeGreaterThan(0);
  if (mock) {
    await expect(cards).toHaveCount(3);
    await expect(main(page).locator('a.creator-card[data-creator="old"]')).toHaveCount(0);
    await expect(main(page).locator('a.creator-card[data-creator="delta"]')).toContainText('No OnlyMonsters account linked yet');
  }
  const first = cards.first();
  const name = (await first.locator('h2').innerText()).split('·')[0].trim();
  await clickAndWait(page, first, 'creators → first creator');
  await expect(main(page).locator('h1')).toContainText(name);
  const spent = await main(page).locator('table.creator-fans tbody tr[data-segment] td:nth-child(4)').allInnerTexts();
  const values = spent.map(money);
  expect(values, 'sorted high → low').toEqual([...values].sort((a, b) => b - a));
  await clickAllFilters(page, page.url().replace(/^https?:\/\/[^/]+/, ''));
  if (mock) {
    await visit(page, '/creators/alpha?notes=with');
    expect(await main(page).locator('table.creator-fans tbody tr[data-segment]').count(), 'fans with notes').toBeGreaterThan(0);
    await expect(main(page).locator('table.creator-fans tbody tr[data-notes="0"]')).toHaveCount(0);
    await visit(page, '/creators/alpha?seg=whale');
    await expect(main(page).locator('tbody tr[data-segment="whale"]')).toHaveCount(1);
  }
});

test('Creators: write a note on a fan, see it in the list, delete it', async ({ page }) => {
  test.skip(!mock, 'writes data: mock only');
  await visit(page, '/creators/alpha');
  const row = main(page).locator('table.creator-fans tbody tr[data-segment]').first();
  await row.locator('details.fan-notes-box summary').click();
  const text = `Likes football, works nights ${Date.now()}`;
  await row.getByLabel('Add note').fill(text);
  await row.getByRole('button', { name: 'Save note' }).click();
  const note = main(page).locator('.note-list li', { hasText: text });
  await expect(note).toBeVisible();
  await expect(note.locator('.pill.src-manual')).toHaveText('Team');
  await visit(page, '/notes?src=manual');
  await expect(main(page).locator('tbody')).toContainText(text);
  await visit(page, '/creators/alpha');
  const again = main(page).locator('table.creator-fans tbody tr[data-segment]').first();
  await again.locator('details.fan-notes-box summary').click();
  const li = again.locator('.note-list li', { hasText: text });
  await li.getByRole('button', { name: 'Delete' }).click();
  await li.getByRole('button', { name: 'Delete this note?' }).click();
  await expect(main(page).locator('.note-list li', { hasText: text })).toHaveCount(0);
});

test('Creators: admin edits a creator (accounts, plan day)', async ({ page }) => {
  test.skip(!mock, 'writes data: mock only');
  await visit(page, '/creators/delta');
  await main(page).locator('summary', { hasText: 'Edit creator' }).click();
  const form = main(page).getByRole('form', { name: 'Edit creator' });
  await form.getByLabel('Niche / branding').fill('Anime, cosplay');
  await form.getByLabel('MM plan due on').selectOption({ label: 'Thursday' });
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByRole('status')).toHaveText('Saved');
  await page.reload();
  await settled(page);
  await expect(main(page).locator('.page-head')).toContainText('Anime, cosplay');
  await expect(main(page).locator('.page-head')).toContainText('MM plan due Thu');
});

test('MM Plan: overview per creator, week navigation, sidebar', async ({ page }) => {
  await visit(page, '/mass-plan');
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'MM Plan', exact: true })).toHaveAttribute('aria-current', 'page');
  const rows = main(page).locator('tbody tr[data-creator]');
  expect(await rows.count(), 'one row per creator').toBeGreaterThan(0);
  for (const text of await rows.locator('td:nth-child(4)').allInnerTexts()) expect(text).toMatch(/^\d+\/21$/);
  const nav = main(page).locator('.week-nav .segmented');
  for (const label of ['Next week', 'Week before', 'This week', 'Week after']) {
    await clickAndWait(page, nav.getByRole('link', { name: label, exact: true }), `mm plan → ${label}`);
  }
  const creators = main(page).locator('.filters .segmented a');
  const n = await creators.count();
  for (let i = 0; i < n; i++) {
    const link = main(page).locator('.filters .segmented a').nth(i);
    await clickAndWait(page, link, `mm plan creator "${(await link.innerText()).trim()}"`);
    await expect(main(page).locator('.filters .segmented a').nth(i)).toHaveAttribute('aria-current', 'true');
    await expect(main(page).locator('table tbody tr').first()).toBeVisible();
  }
});

test('MM Plan: plan a message, track the sent one, approve the week, import from the sheet', async ({ page }) => {
  test.skip(!mock, 'writes data: mock only');
  const yesterday = new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });
  await visit(page, `/mass-plan?c=alpha&w=${yesterday}`);
  // Geplante MM von gestern wurde in OnlyMonsters gesendet: automatisch zugeordnet, Zahlen sichtbar.
  const day = main(page).locator(`tr[data-day="${yesterday}"]`);
  await expect(day.locator('[data-testid="mm-stats"]').first()).toContainText('sent');
  await expect(day.locator('.mm-slot').first().locator('.pill.st-sent')).toHaveText('Sent');
  // Neue MM in einem leeren Slot
  await day.getByRole('button', { name: `+ Add ${yesterday} MM 2` }).click();
  const form = main(page).getByRole('form', { name: `${yesterday} MM 2` });
  await form.getByLabel('Type').selectOption({ label: 'Video + text' });
  await form.getByLabel('Text (caption)').fill('na, schon im Bett? 🙈');
  await form.getByLabel('Instruction for the creator').fill('POV in bed, black lingerie, evening');
  await form.getByLabel('Length').fill('5-10 sec');
  await form.getByLabel('Status').selectOption({ label: 'Content ready' });
  await form.getByRole('button', { name: 'Save' }).click();
  const slot2 = day.locator('td').nth(1).locator('.mm-slot');
  await expect(slot2).toContainText('na, schon im Bett?');
  await expect(slot2.locator('.pill.kind-video')).toHaveText('Video + text');
  await expect(slot2.locator('.pill.st-ready')).toHaveText('Content ready');
  // Freigabe
  await main(page).getByRole('button', { name: 'Send to Tan for approval' }).click();
  await expect(main(page).locator('.week-status .pill')).toHaveText('Waiting for approval');
  await main(page).getByRole('button', { name: 'Request changes' }).click();
  await main(page).getByLabel('Comment (what to change)').fill('More eyecatchers please');
  await main(page).locator('.week-actions form').getByRole('button', { name: 'Request changes' }).click();
  await expect(main(page).locator('.week-status .pill')).toHaveText('Changes requested');
  await expect(main(page).locator('.week-status')).toContainText('More eyecatchers please');
  await main(page).getByRole('button', { name: 'Approve plan' }).click();
  await expect(main(page).locator('.week-status .pill')).toHaveText('Approved');
  // Import (Kopieren/Einfügen aus Google Sheets), nächste Woche
  const next = new Date(Date.parse(`${yesterday}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  await visit(page, `/mass-plan?c=alpha&w=${next}`);
  await main(page).locator('summary', { hasText: 'Import from Google Sheet' }).click();
  await main(page).getByLabel('Paste rows here').fill('Day\t#\tType\tText\tInstruction\nMonday\t1\tAudio\tGood morning babe\tVoice hello, 5 sec\n\t2\tPicture\tHEYY!!\tRed lingerie, bathroom, bright\nSunday\t3\tEyecatcher\t🙈\t');
  await expect(main(page).locator('.import-box [role="status"]').first()).toHaveText('3 messages found.');
  await main(page).getByRole('button', { name: 'Import 3 messages' }).click();
  await expect(main(page).locator('.mm-grid')).toContainText('Good morning babe');
  await expect(main(page).locator('.mm-grid')).toContainText('HEYY!!');
  await expect(main(page).locator('.kpis')).toContainText('3/21');
  // Vorwoche kopieren in die übernächste Woche
  const after = new Date(Date.parse(`${next}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  await visit(page, `/mass-plan?c=alpha&w=${after}`);
  await main(page).getByRole('button', { name: 'Copy last week as a template' }).click();
  await expect(main(page).locator('.mm-grid')).toContainText('Good morning babe');
  await visit(page, `/mass-plan?w=${yesterday}`);
  await expect(main(page).locator('tr[data-creator="alpha"] .pill')).toHaveText('Approved');
});

// ---------- Checklisten und Shift Reports (24.12.) ----------
test('Checklists: day navigation, tick and untick, edit the list', async ({ page }) => {
  await visit(page, '/checklists');
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Checklists', exact: true })).toHaveAttribute('aria-current', 'page');
  const nav = main(page).locator('.week-nav .segmented');
  await clickAndWait(page, nav.getByRole('link', { name: 'Day before', exact: true }), 'checklists → day before');
  await clickAndWait(page, nav.getByRole('link', { name: 'Today', exact: true }), 'checklists → today');
  test.skip(!mock, 'writes data: mock only');

  // Fester Kalendertag: zwischen 23 und 24 Uhr ist „Today“ im Winter schon der nächste Schichttag, die Testdaten liegen auf dem Kalendertag.
  const berlinDay = (at: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(at);
  await visit(page, `/checklists?d=${berlinDay(Date.now())}`);
  const start = main(page).locator('[data-section="start"]');
  await start.getByLabel('Open chats checked').check();
  await expect(start.locator('summary .pill')).toHaveText('1/1');
  await expect(main(page).locator('[data-section="mid"] summary .pill')).toHaveText('0/1');
  await expect(main(page).locator('#day-progress')).toContainText('1 of 5 done');
  await page.reload();
  await settled(page);
  await start.locator('summary').click();
  await expect(start.locator('li')).toContainText('by Test Admin');
  await start.getByLabel('Open chats checked').uncheck();
  await expect(main(page).locator('#day-progress')).toContainText('0 of 5 done');
  // Stat-Check: eine Zeile pro Chatter, Zahlen darunter
  await main(page).locator('[data-section="once"]').getByLabel(/Stat check.*Chatter One/).check();
  await expect(main(page).locator('[data-section="once"] summary .pill')).toHaveText('1/2');
  await expect(main(page).locator('#stat-check tbody tr', { hasText: 'Chatter One' })).toContainText('25 %');

  // Punkt anlegen, ausblenden
  await main(page).locator('#edit-list > summary').click();
  await main(page).getByRole('button', { name: 'Add item' }).click();
  const form = main(page).getByRole('form', { name: 'Add item' });
  await form.getByLabel('Item', { exact: true }).fill('Feed posts checked');
  for (const s of ['Start of shift', 'Middle of shift', 'End of shift']) await form.getByLabel(s).uncheck();
  await form.getByLabel('Once a day').check();
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(main(page).locator('[data-section="once"]').getByLabel('Feed posts checked')).toBeVisible();
  await main(page).locator('#edit-list li', { hasText: 'Feed posts checked' }).getByRole('button', { name: 'Hide' }).click();
  await expect(main(page).locator('[data-section="once"]').getByLabel('Feed posts checked')).toHaveCount(0);
  // Künftiger Tag: noch nicht abhakbar
  await visit(page, `/checklists?d=${berlinDay(Date.now() + 2 * 86_400_000)}`);
  await expect(main(page).locator('[data-section="start"]').getByLabel('Open chats checked')).toBeDisabled();
  // Chatter-Liste mit Stand pro Person
  await clickAndWait(page, main(page).locator('.filters a', { hasText: 'Chatter list' }), 'checklists → chatter list');
  await expect(main(page).locator('#chatter-progress tr[data-person="chatter@test.local"]')).toContainText('0/1');
});

test('Shift Reports: write, duplicate is refused, edit, filter, delete', async ({ page, problems }) => {
  test.skip(!mock, 'writes data: mock only');
  await visit(page, '/shift-reports');
  await main(page).locator('#new-report > summary').click();
  const form = main(page).getByRole('form', { name: 'New report' });
  const fill = async () => {
    await form.locator('select').first().selectOption('2');
    await form.locator('select').nth(1).selectOption({ label: 'Alpha' });
    await form.getByLabel('Gross texting & tips ($)').fill('1.250,50');
    await form.getByLabel('PPVs sent').fill('20');
    await form.getByLabel('PPVs unlocked').fill('30');
    await form.getByLabel('What we need').fill('New lingerie set');
    await form.getByRole('button', { name: 'Save report' }).click();
  };
  await fill();
  await expect(form.getByRole('alert')).toHaveText('PPVs unlocked cannot be more than PPVs sent.');
  await form.getByLabel('PPVs unlocked').fill('5');
  await form.getByRole('button', { name: 'Save report' }).click();
  await expect(form.getByRole('status')).toHaveText('Report saved');
  const card = main(page).locator('.report-card', { hasText: 'New lingerie set' });
  await expect(card).toContainText('$1,251');
  await expect(card).toContainText('$1,000'); // Net = 80 %
  await expect(card).toContainText('MM replies: —');
  await fill();
  await form.getByLabel('PPVs unlocked').fill('5');
  await form.getByRole('button', { name: 'Save report' }).click();
  await expect(form.getByRole('alert')).toContainText('You already wrote a report');
  // Genau diese drei Ablehnungen sind gewollt (zweimal ungültige PPV-Zahl, einmal doppelt); der Browser meldet sie als Konsolenfehler.
  expect(problems.list.map(p => p.match(/status of (\d+)/)?.[1])).toEqual(['400', '400', '409']);
  problems.list.length = 0;
  await card.getByRole('button', { name: 'Edit' }).click();
  const edit = main(page).getByRole('form', { name: 'Edit' });
  await edit.getByLabel('Other notes').fill('Mike is back');
  await edit.getByRole('button', { name: 'Save report' }).click();
  await expect(card).toContainText('Mike is back');
  await clickAndWait(page, main(page).locator('.filters a', { hasText: 'Charlie' }), 'reports → Charlie');
  await expect(card).toHaveCount(0);
  await expect(main(page).locator('.report-card')).toHaveCount(1);
  await visit(page, '/shift-reports');
  await card.getByRole('button', { name: 'Delete' }).click();
  await card.getByRole('button', { name: 'Delete this report?' }).click();
  await expect(card).toHaveCount(0);
});

// ---------- Scripts (24.12.) ----------
test('Scripts: tabs, filters, search, fan name and copy', async ({ page, context }) => {
  test.skip(!mock, 'relies on the test data: mock only');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await visit(page, '/scripts');
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Scripts', exact: true })).toHaveAttribute('aria-current', 'page');
  const card = main(page).locator('[data-script="e1"]');
  await expect(card.locator('summary')).toContainText('2 PPVs · $35 in total');
  await expect(card.locator('.price-ladder')).toHaveText('$10 → $25');
  await card.locator('summary').click();
  await expect(card.locator('[data-flagged]')).toHaveText('On the word list: testword');
  await expect(card.locator('li').first()).toContainText('Hey, how was your day?');
  await main(page).getByLabel('Fan name').fill('Tom');
  await card.locator('li').first().getByRole('button', { name: 'Copy' }).click();
  await expect(card.locator('li').first().getByRole('button')).toHaveText('✓ Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Hey Tom, how was your day?');

  const filters = main(page).locator('#script-filters');
  await clickAndWait(page, filters.getByRole('link', { name: 'Welcome', exact: true }), 'scripts → welcome');
  await expect(main(page).locator('[data-script]')).toHaveCount(1);
  await clickAndWait(page, filters.getByRole('link', { name: 'All', exact: true }).first(), 'scripts → all');
  await clickAndWait(page, filters.getByRole('link', { name: 'Alpha', exact: true }), 'scripts → Alpha');
  await clickAndWait(page, filters.getByRole('link', { name: 'German', exact: true }), 'scripts → German');
  await expect(main(page).locator('[data-script]')).toHaveCount(1);
  await main(page).getByRole('searchbox', { name: 'Search' }).fill('nothing here');
  await main(page).getByRole('button', { name: 'Search' }).click();
  await expect(main(page).locator('[data-empty]')).toHaveText('Nothing matches this filter.');
  await clickAndWait(page, main(page).getByRole('link', { name: 'Clear' }), 'scripts → clear search');

  const tabs = main(page).locator('#script-tabs');
  await clickAndWait(page, tabs.getByRole('link', { name: 'Replies' }), 'scripts → replies');
  await main(page).locator('[data-entry="f1"] summary').click();
  await expect(main(page).locator('[data-entry="f1"] li')).toHaveCount(2);
  await clickAndWait(page, tabs.getByRole('link', { name: 'Playbook' }), 'scripts → playbook');
  await expect(main(page).locator('[data-entry="f2"]')).toContainText('How to start');
  await clickAndWait(page, tabs.getByRole('link', { name: 'Word check' }), 'scripts → word check');
  const check = main(page).locator('#word-check');
  await check.getByRole('textbox').fill('all fine');
  await expect(check.getByRole('status')).toHaveText('No word from the list found.');
  await check.getByRole('textbox').fill('a TESTWORD!');
  await expect(check.getByRole('status')).toContainText('testword · Only for the test');
});

test('Scripts: admin adds, edits, hides; chatter only reads', async ({ page, browser, problems }) => {
  test.skip(!mock, 'writes data: mock only');
  await visit(page, '/scripts');
  await main(page).getByRole('button', { name: 'New script' }).click();
  const form = main(page).getByRole('form', { name: 'New script' });
  await form.getByLabel('Title').fill('My new script');
  await form.getByLabel('Message to the fan').fill('Hello there');
  await form.getByRole('button', { name: 'Add step' }).click();
  await form.getByLabel('Message to the fan').nth(1).fill('Paid part');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByRole('alert')).toHaveText('Every PPV needs a price between $0.01 and $1,000.');
  await form.getByLabel('Price ($)').fill('12,50');
  await form.getByRole('button', { name: 'Move up' }).nth(1).click();
  await form.getByRole('button', { name: 'Save' }).click();
  const card = main(page).locator('.script-card', { hasText: 'My new script' });
  await expect(card.locator('summary')).toContainText('$12.50');
  await card.locator('summary').click();
  await expect(card.locator('.script-steps li').first()).toContainText('Paid part');
  await card.getByRole('button', { name: 'Edit' }).click();
  const edit = main(page).getByRole('form', { name: 'Edit' });
  await edit.getByRole('button', { name: 'Remove' }).nth(1).click();
  await edit.getByLabel('Title').fill('My edited script');
  await edit.getByRole('button', { name: 'Save' }).click();
  const edited = main(page).locator('.script-card', { hasText: 'My edited script' });
  await edited.locator('summary').click();
  await expect(edited.locator('.script-steps li')).toHaveCount(1);
  await edited.getByRole('button', { name: 'Hide' }).click();
  await expect(edited.locator('summary')).toContainText('hidden');

  await visit(page, '/scripts?tab=word');
  await main(page).getByRole('button', { name: 'New word' }).click();
  const word = main(page).getByRole('form', { name: 'New word' });
  await word.getByLabel('Word or phrase').fill('second word');
  await word.getByRole('button', { name: 'Save' }).click();
  const added = main(page).locator('#word-list li', { hasText: 'second word' });
  await added.getByRole('button', { name: 'Hide' }).click();
  await expect(added).toContainText('hidden');
  await added.getByRole('button', { name: 'Show again' }).click();
  await expect(added.getByRole('button', { name: 'Hide' })).toBeVisible();

  // Chatter: sieht nur Eingeblendetes und kann nichts ändern, auch nicht über die API.
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const cp = await ctx.newPage();
  await cp.goto('/login');
  await cp.locator('input').first().fill('chatter@test.local');
  await cp.locator('input[type="password"]').fill(process.env.E2E_PASSWORD!);
  await cp.locator('input[type="password"]').press('Enter');
  await cp.waitForURL(u => !u.pathname.startsWith('/login'));
  await cp.goto('/scripts');
  await expect(cp.locator('[data-script="e1"]')).toBeVisible();
  await expect(cp.locator('.script-card', { hasText: /hidden|My edited script/ })).toHaveCount(0);
  await expect(cp.getByRole('button', { name: 'New script' })).toHaveCount(0);
  const res = await cp.request.post('/api/scripts', { data: { action: 'script-active', id: 'e1', active: false } });
  expect(res.status()).toBe(403);
  await ctx.close();
  expect(problems.list.filter(p => !p.includes('400'))).toEqual([]);
  problems.list.length = 0; // die 400 der Preisprüfung ist gewollt
});

// ---------- Bedienung (27.12.): Handy-Menü, Overlays, Klickverhalten, Fehlerseite ----------
test('Mobile: menu is collapsed, opens, navigates and closes; calendar sheet fits the screen', async ({ page }) => {
  await visit(page, '/alerts');
  await expect(page.getByRole('button', { name: 'Menu' }), 'no menu button on desktop').toBeHidden();
  await page.setViewportSize({ width: 390, height: 664 });
  await visit(page, '/alerts');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav).toBeHidden();
  expect((await main(page).locator('h1').first().boundingBox())!.y, 'content starts near the top').toBeLessThan(120);
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(nav).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();
  await expect(page.getByRole('button', { name: 'Menu' })).toBeFocused();
  await page.getByRole('button', { name: 'Menu' }).click();
  await nav.getByRole('link', { name: 'Overview', exact: true }).click();
  await page.waitForURL(u => u.pathname === '/');
  await settled(page);
  await expect(nav).toBeHidden();

  await main(page).locator('.range button', { hasText: 'More' }).click();
  const sheet = page.getByRole('dialog', { name: 'Custom range' });
  await expect.poll(async () => { const b = (await sheet.boundingBox())!; return b.y >= 0 && b.y + b.height <= 665; }, { message: 'sheet is fully visible' }).toBe(true);
  await page.mouse.click(195, 30);
  await expect(sheet).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'no sideways scrolling').toBeLessThanOrEqual(0);
});

test('Calendar: focus goes in, Escape brings it back, clicked filter is marked at once', async ({ page }) => {
  await visit(page, '/');
  const more = main(page).locator('.range button', { hasText: 'More' });
  await more.click();
  const dialog = page.getByRole('dialog', { name: 'Custom range' });
  await expect(dialog.getByRole('link').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();
  await page.route(u => u.searchParams.has('_rsc'), async r => { await new Promise(done => setTimeout(done, 800)); await r.continue(); });
  const yesterday = main(page).locator('.range .segmented a', { hasText: 'Yesterday' });
  await yesterday.click();
  await expect(yesterday).toHaveAttribute('data-target', '', { timeout: 500 });
  await settled(page);
  await expect(yesterday).toHaveAttribute('aria-current', 'true');
  await expect(yesterday).not.toHaveAttribute('data-target');
});

test('Copy chat link: “Copied” goes away again', async ({ page, context, baseURL }) => {
  test.skip(!mock, 'needs known test data');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
  await visit(page, '/alerts');
  await main(page).getByRole('button', { name: 'Copy chat link' }).first().click();
  await expect(main(page).getByRole('button', { name: '✓ Copied' })).toHaveCount(1);
  await expect(main(page).getByRole('button', { name: '✓ Copied' })).toHaveCount(0, { timeout: 8000 });
});

test('MM Plan: delete asks first', async ({ page }) => {
  test.skip(!mock, 'writes data: mock only');
  const day = new Date(Date.now() + 28 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });
  await visit(page, `/mass-plan?c=alpha&w=${day}`);
  const row = main(page).locator(`tr[data-day="${day}"]`);
  await row.getByRole('button', { name: `+ Add ${day} MM 1` }).click();
  const form = main(page).getByRole('form', { name: `${day} MM 1` });
  await form.getByLabel('Text (caption)').fill('delete me');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(row).toContainText('delete me');
  await row.getByRole('button', { name: 'Edit' }).click();
  await form.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(form, 'first click only asks').toBeVisible();
  await form.getByRole('button', { name: 'Delete this message?' }).click();
  await expect(row).not.toContainText('delete me');
});

test('Page error: clear message, sidebar stays, “Try again” recovers', async ({ page, problems }) => {
  test.skip(!mock, 'breaks the mock database on purpose');
  // Nur /traffic liest diese Tabelle, damit parallele Tests nicht betroffen sind.
  const fail = (table: string) => page.request.get(`http://127.0.0.1:54329/__mock/fail${table && `?table=${table}`}`);
  try {
    await fail('link_clicks');
    await page.goto('/traffic');
    await expect(main(page).getByRole('heading', { name: 'This page could not be loaded' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  } finally { await fail(''); }
  await main(page).getByRole('button', { name: 'Try again' }).click();
  await expect(main(page).getByRole('heading', { level: 1 }).first()).not.toHaveText('This page could not be loaded', { timeout: 15_000 });
  await expect(main(page).locator('.card').first()).toBeVisible();
  // Der Fehler war gewollt.
  problems.list.length = 0;
});
