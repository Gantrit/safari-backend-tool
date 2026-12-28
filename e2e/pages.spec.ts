import { test, expect, hasLogin, mock, main, nav, num, needs, berlinDay, visit, clickAndWait, settled, MAX_NAV_MS } from './fixtures';
import type { Page } from '@playwright/test';

// Klickt angemeldet durch alle Seiten, Filter, Kalender und Buttons. Ändert keine Daten: Die Tests laufen gleichzeitig und auch gegen die Live-Seite.
// Tests, die etwas speichern, stehen in work.spec.ts.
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
const RANGES = ['today', 'yesterday', '7d', '30d', 'this_week', 'last_week', 'this_month', 'last_month', 'all'];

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

/** Eigener Zeitraum über das Menü: die letzten 3 Tage. */
async function applyCustomRange(page: Page, path: string) {
  const from = berlinDay(-2), to = berlinDay();
  await rangeBox(page).locator('.segmented button').click();
  const dialog = rangeBox(page).getByRole('dialog', { name: 'Custom range' });
  await dialog.getByLabel('From').fill(from);
  await dialog.getByLabel('To').fill(to);
  const start = Date.now();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await page.waitForURL(url => url.searchParams.get('range') === 'custom' && url.searchParams.get('from') === from && url.searchParams.get('to') === to);
  await settled(page);
  expect(Date.now() - start, `${path} custom range took too long`).toBeLessThan(MAX_NAV_MS);
}

/** Seite ohne Browser abrufen: lädt sie ohne Fehlerseite? Rund zehnmal schneller als ein Klick, deshalb für alle Zeiträume. */
async function loads(page: Page, address: string) {
  const res = await page.request.get(address, { maxRedirects: 0 });
  expect(res.status(), address).toBe(200);
  const html = await res.text();
  // Scheitert eine Seite beim Laden der Daten, antwortet Next.js trotzdem mit 200 und legt den Fehlercode ins HTML.
  expect(html.includes('data-dgst'), `${address} shows the error page`).toBe(false);
  const text = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '').replace(/<[^>]*>/g, ' ');
  expect(text.match(/NaN|undefined|Invalid Date|\[object Object\]/)?.[0], `broken value on ${address}`).toBeUndefined();
}

for (const p of PAGES) {
  test(`${p.nav}: filters, every range, broken addresses`, async ({ page }) => {
    await visit(page, p.path);
    await expect(nav(page).getByRole('link', { name: p.nav, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(main(page).getByRole('button', { name: 'Refresh now' })).toHaveCount(p.refresh ? 1 : 0);
    await clickAllFilters(page, p.path);
    await applyCustomRange(page, p.path);
    const addresses = [
      ...RANGES.map(r => `range=${r}`),
      // Veraltete Lesezeichen und Tippfehler dürfen keine Seite umwerfen.
      'creator=abc&fc=abc&c=abc&status=abc&range=abc', 'range=custom&from=2026-02-31&to=x', 'range=custom&from=0001-01-01&to=9999-12-31',
    ].map(q => `${p.path}?${q}`);
    // Live nacheinander, damit die Datenbank nicht 12 Seiten auf einmal rechnen muss.
    if (mock) await Promise.all(addresses.map(a => loads(page, a)));
    else for (const a of addresses) await loads(page, a);
  });
}

test('Calendar: quick bar, every entry of the menu, opens with the range shown', async ({ page }) => {
  await visit(page, '/subs');
  const quick = rangeBox(page).locator('.segmented > a');
  const more = rangeBox(page).locator('.segmented > button');
  expect((await rangeBox(page).locator('.segmented > a, .segmented > button').allInnerTexts()).map(s => s.replace('▾', '').trim())).toEqual(['Today', 'Yesterday', '7 days', 'More']);
  for (let i = 0; i < 3; i++) {
    await clickAndWait(page, quick.nth(i), `range ${i + 1} of the quick bar`);
    await expect(quick.nth(i)).toHaveAttribute('aria-current', 'true');
  }
  for (let i = 0; i < RANGES.length - 3; i++) {
    await more.click();
    await expect(rangeBox(page).locator('.range-item')).toHaveCount(RANGES.length - 3);
    const item = rangeBox(page).locator('.range-item').nth(i);
    const label = (await item.innerText()).trim();
    await clickAndWait(page, item, `range menu "${label}"`);
    await expect(more).toContainText(label);
    await expect(rangeBox(page).locator('.range-span')).not.toBeEmpty();
  }
  // Nach dem Wechsel auf „Yesterday“ stehen im Menü dessen Tage, nicht die vom ersten Laden.
  await clickAndWait(page, quick.nth(1), 'range "Yesterday"');
  await more.click();
  await expect(rangeBox(page).getByLabel('From', { exact: true })).toHaveValue(berlinDay(-1));
  await expect(rangeBox(page).getByLabel('To', { exact: true })).toHaveValue(berlinDay(-1));
});

test('New Subs: “No message from us” from Insights shows only those fans', async ({ page }) => {
  await visit(page, '/subs?range=7d&status=no_message');
  const list = main(page).locator('details#fans');
  const chip = list.locator('.fan-step a[aria-current="true"]', { hasText: 'No message from us' });
  await expect(chip).toHaveCount(1);
  const n = num(await chip.innerText());
  needs(n > 0, 'fans without a message');
  if (n <= 300) await expect(list.locator('tr.fan-row')).toHaveCount(n);
});

test('sidebar navigation reaches every page', async ({ page }) => {
  await visit(page, '/');
  for (const name of [...PAGES.slice(1).map(p => p.nav), 'MM Plan', 'Checklists', 'Scripts', PAGES[0].nav]) {
    const link = nav(page).getByRole('link', { name, exact: true });
    await clickAndWait(page, link, `sidebar → ${name}`);
    await expect(link).toHaveAttribute('aria-current', 'page');
  }
  const tracker = nav(page).getByRole('link', { name: /Social Tracker/ });
  await expect(tracker).toHaveAttribute('target', '_blank');
  await expect(tracker).toHaveAttribute('href', /^https:\/\//);
});

test('New Subs: notes open, chat link is copied for OnlyMonsters', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL!).origin });
  await visit(page, '/subs?range=7d&status=all');
  const notes = main(page).getByRole('button', { name: 'Notes', exact: true });
  needs(await notes.count() > 0, 'subs in the last 7 days');
  await notes.first().click();
  const box = main(page).locator('.notes').first();
  await expect(box.locator('button[aria-expanded]')).toHaveAttribute('aria-expanded', 'true');
  await box.getByRole('button', { name: 'Hide notes' }).click();
  await expect(box.getByRole('button', { name: 'Notes', exact: true })).toBeVisible();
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
  if (mock) {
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
  if (mock) {
    await expect(main(page).locator('.notice')).toContainText('ANTHROPIC_API_KEY');
    await visit(page, '/fans');
    await expect(main(page).getByTestId('ai-summary')).toHaveCount(0);
  }
});

test('Overview → creator → New Subs fan list of that creator', async ({ page }) => {
  await visit(page, '/?range=7d');
  const rows = main(page).locator('tbody tr').filter({ has: page.locator('a[href^="/subs"]') });
  const n = await rows.count();
  needs(n > 0, 'creators on Overview');
  for (let i = 0; i < n; i++) {
    await visit(page, '/?range=7d');
    const row = main(page).locator('tbody tr').filter({ has: page.locator('a[href^="/subs"]') }).nth(i);
    const name = (await row.locator('td').first().locator('strong').innerText()).trim();
    const newSubs = num(await row.locator('td').nth(1).innerText());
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
    expect(num(await all.innerText()), `${name}: list total = overview new subs`).toBe(newSubs);
    await expect(list.locator('.fan-step a[aria-current="true"]', { hasText: /^Open \d+/ })).toHaveCount(1);
  }
  await visit(page, '/');
  await clickAndWait(page, main(page).locator('a[href^="/welcome"]').first(), 'overview → welcome');
});

test('New Subs: breakdown and fan list add up; creator first, then new/returning, then status', async ({ page }) => {
  await visit(page, '/subs?range=7d&status=all');
  const list = main(page).locator('details#fans');
  // Aufteilung oben und Liste unten zeigen dieselbe Zahl neuer Subs.
  const newSubs = num(await main(page).locator('.breakdown-total strong').innerText());
  const groups = (await main(page).locator('.group-head .big').allInnerTexts()).map(num);
  expect(groups).toHaveLength(2);
  expect(groups[0] + groups[1], 'first-time + returning = new subs').toBe(newSubs);
  await expect(list.locator('.fan-step a', { hasText: /^All new subs \d+/ })).toHaveText(new RegExp(`^All new subs ${newSubs}$`));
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
    const st = async (re: RegExp) => num(await list.locator('.fan-step').nth(2).locator('a', { hasText: re }).innerText());
    expect((await st(/^Open \d+/)) + (await st(/^Replied \d+/)), `${label}: open + replied = all`).toBe(await st(/^All \d+/));
  }
  expect(sum, 'creator chips add up to all creators').toBe(total);
});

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

test('New Subs by creator: replied as "x of y", no separate returning column', async ({ page }) => {
  await visit(page, '/subs?range=7d');
  const table = main(page).locator('section.card', { has: page.getByRole('heading', { name: 'By creator' }) }).locator('table');
  const head = table.locator('thead');
  await expect(head.getByRole('columnheader', { name: 'Returning', exact: true })).toHaveCount(0);
  await expect(head.getByRole('columnheader', { name: 'First-time', exact: true })).toHaveCount(0);
  await expect(head.getByRole('columnheader', { name: 'First-time replied', exact: true })).toHaveCount(1);
  await expect(head.getByRole('columnheader', { name: 'Returning replied', exact: true })).toHaveCount(1);
  for (const row of await table.locator('tbody tr').all()) {
    const subs = num(await row.locator('td').nth(1).innerText());
    const types = await Promise.all([2, 3, 4].map(async i => num(await row.locator('td').nth(i).innerText())));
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
  needs(n > 0, 'findings in the last 7 days');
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
  if (mock) {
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
  if (mock) {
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

test('Fan Priority: waiting fans first, list and spender filters narrow the list', async ({ page }) => {
  await visit(page, '/fans');
  const head = main(page).locator('table thead');
  for (const col of ['Spender', 'Last chat', 'Last active', 'Subscribed since']) await expect(head.getByRole('columnheader', { name: col, exact: true })).toHaveCount(1);
  await expect(head.getByRole('columnheader', { name: 'Now', exact: true })).toHaveCount(0);
  const rows = main(page).locator('tbody tr[data-segment]');
  const spender = main(page).locator('[data-step="spender"] .segmented a');
  const list = main(page).locator('[data-step="list"] .segmented a');
  if (mock) {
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
  needs(await rows.count() >= 2, '2 mass messages');
  const revenue = async () => (await rows.locator('td:nth-child(10)').allInnerTexts()).map(num);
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
  let sum = 0;
  for (let i = 0; i < n - 1; i++) sum += num(await rows.nth(i).locator('td').nth(1).innerText());
  const total = num(await rows.nth(n - 1).locator('td').nth(1).innerText());
  expect(Math.abs(sum - total), 'sources = total (rounding)').toBeLessThanOrEqual(n);
});

test('Chatters: chatter insights below the per-chatter table', async ({ page }) => {
  await visit(page, '/chatter?range=7d');
  const box = main(page).locator('#chatter-insights');
  await expect(box).toBeVisible();
  await expect(box.locator('h2')).toContainText('Chatter insights');
  if (mock) await expect(box.locator('.finding')).not.toHaveCount(0);
  const order = await main(page).locator('section.card').evaluateAll(els => els.map(e => e.id || e.querySelector('h2')?.textContent || ''));
  expect(order.at(-1), 'insights come last').toBe('chatter-insights');
});

test('Chatters: column picker hides and restores columns, choice survives reload', async ({ page }) => {
  await visit(page, '/chatter?range=7d');
  const table = main(page).locator('section.card table').last();
  needs(await table.locator('tbody tr').count() > 0, 'chatter data');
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
  const values = spent.map(num);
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

test('MM Plan: overview per creator, week navigation, sidebar', async ({ page }) => {
  await visit(page, '/mass-plan');
  await expect(nav(page).getByRole('link', { name: 'MM Plan', exact: true })).toHaveAttribute('aria-current', 'page');
  const rows = main(page).locator('tbody tr[data-creator]');
  expect(await rows.count(), 'one row per creator').toBeGreaterThan(0);
  for (const text of await rows.locator('td:nth-child(4)').allInnerTexts()) expect(text).toMatch(/^\d+\/21$/);
  const steps = main(page).locator('.week-nav .segmented');
  for (const label of ['Next week', 'Week before', 'This week', 'Week after']) {
    await clickAndWait(page, steps.getByRole('link', { name: label, exact: true }), `mm plan → ${label}`);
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

test('Scripts: tabs, filters, search, fan name and copy', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await visit(page, '/scripts');
  await expect(nav(page).getByRole('link', { name: 'Scripts', exact: true })).toHaveAttribute('aria-current', 'page');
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

test('Mobile: menu is collapsed, opens, navigates and closes; calendar sheet fits the screen', async ({ page }) => {
  await visit(page, '/alerts');
  await expect(page.getByRole('button', { name: 'Menu' }), 'no menu button on desktop').toBeHidden();
  await page.setViewportSize({ width: 390, height: 664 });
  await visit(page, '/alerts');
  await expect(nav(page)).toBeHidden();
  expect((await main(page).locator('h1').first().boundingBox())!.y, 'content starts near the top').toBeLessThan(120);
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(nav(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(nav(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Menu' })).toBeFocused();
  await page.getByRole('button', { name: 'Menu' }).click();
  await nav(page).getByRole('link', { name: 'Overview', exact: true }).click();
  await page.waitForURL(u => u.pathname === '/');
  await settled(page);
  await expect(nav(page)).toBeHidden();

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
  await page.clock.install();
  await visit(page, '/alerts');
  await main(page).getByRole('button', { name: 'Copy chat link' }).first().click();
  await expect(main(page).getByRole('button', { name: '✓ Copied' })).toHaveCount(1);
  await page.clock.fastForward(4000);
  await expect(main(page).getByRole('button', { name: '✓ Copied' })).toHaveCount(0);
});

test('Times are shown in Berlin time, also on a device in another time zone', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, storageState: 'e2e/.auth/user.json', locale: 'en-GB', timezoneId: 'Asia/Manila' });
  const page = await context.newPage();
  await visit(page, '/subs?range=7d&status=all');
  const stamp = main(page).locator('tr.fan-row time').first();
  needs(await stamp.count() > 0, 'subs in the last 7 days');
  const expected = new Date((await stamp.getAttribute('datetime'))!).toLocaleTimeString('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
  await expect(stamp).toContainText(expected);
  await context.close();
});
