import { test, expect, hasLogin, visit, settled } from './fixtures';
import type { Browser, Page } from '@playwright/test';

// Settings: Einladen, Rollen, Seitenrechte, Zugang entziehen.
// Gegen die Live-Seite nur lesend (keine echten Einladungen); alles Ändernde läuft mit E2E_MOCK=1 gegen den Mock.
test.skip(!hasLogin, 'E2E_EMAIL / E2E_PASSWORD not set');

const mock = process.env.E2E_MOCK === '1';
const MOCK_URL = 'http://127.0.0.1:54329';
const main = (page: Page) => page.locator('main.content');
const nav = (page: Page) => page.getByRole('navigation', { name: 'Main navigation' });
const row = (page: Page, email: string) => main(page).locator(`tr[data-email="${email}"]`);

async function isAdmin(page: Page) {
  await visit(page, '/subs');
  return (await nav(page).getByRole('link', { name: 'Settings' }).count()) > 0;
}

async function signIn(browser: Browser, email: string) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, locale: 'en-GB', timezoneId: 'Europe/Berlin' });
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByRole('button', { name: 'Password', exact: true }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('mock-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(url => !url.pathname.startsWith('/login'));
  return { page, close: () => context.close() };
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  if (mock) await request.post(`${MOCK_URL}/__mock/reset`);
});

test('non-admins cannot open Settings', async ({ page }) => {
  test.skip(await isAdmin(page), 'test account is admin');
  await page.goto('/settings');
  await expect(page).not.toHaveURL(/\/settings/);
  await expect(main(page).getByRole('alert')).toContainText('no access');
});

test('Settings page shows invite form and team', async ({ page }) => {
  test.skip(!(await isAdmin(page)), 'test account is not admin');
  await visit(page, '/settings');
  await expect(nav(page).getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');
  const form = main(page).getByRole('form', { name: 'Invite someone' });
  await expect(form.getByLabel('Email')).toBeVisible();
  // Rolle wechseln: Admin = alle Seiten, Chatter = Häkchen mit Standard ohne Traffic.
  await form.getByRole('radio', { name: 'Admin' }).click();
  await expect(form.getByText('all pages')).toBeVisible();
  await form.getByRole('radio', { name: 'Chatter' }).click();
  for (const p of ['Overview', 'New Subs', 'Welcome Messages', 'Chatters']) await expect(form.getByLabel(p)).toBeChecked();
  await expect(form.getByLabel('Traffic')).not.toBeChecked();
  // Eigene Zeile: keine Sperre/Entfernen, Rolle fest.
  const me = main(page).locator('tr', { hasText: 'you' });
  await expect(me).toHaveCount(1);
  await expect(me.getByRole('button', { name: 'Revoke access' })).toHaveCount(0);
  await expect(me.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await expect(me.getByRole('radio', { name: 'Chatter' })).toBeDisabled();
});

test('invite: validation, new person, existing login, duplicate', async ({ page, request }) => {
  test.skip(!mock, 'sends real invite emails: mock only (E2E_MOCK=1)');
  await visit(page, '/settings');
  const form = main(page).getByRole('form', { name: 'Invite someone' });
  const status = form.getByRole('status');

  // Chatter ohne Seiten geht nicht.
  await form.getByLabel('Email').fill('new.chatter@test.local');
  for (const p of ['Alerts', 'Notes', 'Creators', 'MM Plan', 'Overview', 'New Subs', 'Welcome Messages', 'Fan Priority', 'Chatters']) await form.getByLabel(p, { exact: true }).uncheck();
  await form.getByRole('button', { name: 'Send invite' }).click();
  await expect(status).toHaveText('Tick at least one page.');

  // Neue Person mit Traffic.
  await form.getByLabel('Name').fill('New Chatter');
  await form.getByLabel('New Subs').check();
  await form.getByLabel('Traffic').check();
  await form.getByRole('button', { name: 'Send invite' }).click();
  await expect(status).toContainText('Invite sent to new.chatter@test.local');
  const outbox = await (await request.get(`${MOCK_URL}/__mock/outbox`)).json();
  expect(outbox.at(-1)).toMatchObject({ type: 'invite', email: 'new.chatter@test.local' });
  expect(outbox.at(-1).redirect_to).toMatch(/\/auth\/callback$/);
  const added = row(page, 'new.chatter@test.local');
  await expect(added).toBeVisible();
  await expect(added.getByLabel('New Subs')).toBeChecked();
  await expect(added.getByLabel('Traffic')).toBeChecked();
  await expect(added.getByLabel('Overview')).not.toBeChecked();

  // Login existiert schon (Social Tracker): eingetragen, keine Mail.
  await form.getByLabel('Email').fill('Tracker@Test.local ');
  await form.getByLabel('Overview').check();
  await form.getByRole('button', { name: 'Send invite' }).click();
  await expect(status).toContainText('already have an account');
  const out2 = await (await request.get(`${MOCK_URL}/__mock/outbox`)).json();
  expect(out2.at(-1)).toMatchObject({ type: 'otp', email: 'tracker@test.local' });
  await expect(row(page, 'tracker@test.local')).toBeVisible();

  // Doppelt.
  await form.getByLabel('Email').fill('chatter@test.local');
  await form.getByRole('button', { name: 'Send invite' }).click();
  await expect(status).toHaveText('This email is already in the team.');
});

test('rights: chatter sees only allowed pages, Traffic can be unlocked, access revoked', async ({ page, browser }) => {
  test.skip(!mock, 'changes team rights: mock only (E2E_MOCK=1)');
  const chatter = await signIn(browser, 'chatter@test.local');
  const cp = chatter.page;
  await settled(cp);
  await expect(nav(cp).getByRole('link', { name: 'New Subs' })).toBeVisible();
  await expect(nav(cp).getByRole('link', { name: 'Social Media' })).toHaveCount(0);
  await expect(nav(cp).getByRole('link', { name: 'Settings' })).toHaveCount(0);
  // Chatter: Alarme und Fan-Priorität ja, Insights/Umsatz nur für Admins (oder per Häkchen).
  await expect(nav(cp).getByRole('link', { name: 'Alerts' })).toBeVisible();
  await expect(nav(cp).getByRole('link', { name: 'Fan Priority' })).toBeVisible();
  await expect(nav(cp).getByRole('link', { name: 'Insights' })).toHaveCount(0);
  for (const path of ['/traffic', '/settings', '/insights', '/revenue']) {
    await cp.goto(path);
    await expect(cp).toHaveURL(/denied=/);
    await expect(main(cp).getByRole('alert')).toContainText('no access');
  }

  // Admin schaltet Traffic frei und nimmt Chatters weg.
  await visit(page, '/settings');
  const r = row(page, 'chatter@test.local');
  await r.getByLabel('Traffic').check();
  await r.getByLabel('Chatters').uncheck();
  await r.getByRole('button', { name: 'Save' }).click();
  await expect(r.getByRole('status')).toHaveText('Saved');
  await page.reload();
  await expect(row(page, 'chatter@test.local').getByLabel('Traffic')).toBeChecked();

  await cp.goto('/subs');
  await settled(cp);
  await expect(nav(cp).getByRole('link', { name: 'Social Media' })).toBeVisible();
  await expect(nav(cp).getByRole('link', { name: 'Chatters' })).toHaveCount(0);
  await cp.goto('/traffic');
  await expect(cp).toHaveURL(/\/traffic/);
  await cp.goto('/chatter');
  await expect(cp).toHaveURL(/denied=chatter/);

  // Rolle Admin → sieht Settings; zurück auf Chatter.
  await r.getByRole('radio', { name: 'Admin' }).click();
  await r.getByRole('button', { name: 'Save' }).click();
  await expect(r.getByRole('status')).toHaveText('Saved');
  await cp.goto('/settings');
  await expect(cp).toHaveURL(/\/settings$/);
  await row(page, 'chatter@test.local').getByRole('radio', { name: 'Chatter' }).click();
  await row(page, 'chatter@test.local').getByRole('button', { name: 'Save' }).click();
  await expect(row(page, 'chatter@test.local').getByRole('status')).toHaveText('Saved');

  // Zugang entziehen wirkt sofort, wieder geben ebenso.
  await row(page, 'chatter@test.local').getByRole('button', { name: 'Revoke access' }).click();
  await expect(row(page, 'chatter@test.local')).toContainText('Access revoked');
  await cp.goto('/subs');
  await expect(cp).toHaveURL(/\/not-authorized/);
  await row(page, 'chatter@test.local').getByRole('button', { name: 'Give access again' }).click();
  await expect(row(page, 'chatter@test.local')).toContainText('Active');
  await cp.goto('/subs');
  await expect(cp).toHaveURL(/\/subs/);
  await chatter.close();
});

test('rename, resend invite and remove a member', async ({ page }) => {
  test.skip(!mock, 'changes the team: mock only (E2E_MOCK=1)');
  await visit(page, '/settings');
  const r = row(page, 'new.chatter@test.local');
  await r.getByLabel('Name new.chatter@test.local').fill('JC');
  await r.getByRole('button', { name: 'Save' }).click();
  await expect(r.getByRole('status')).toHaveText('Saved');
  await r.getByRole('button', { name: 'Send login link' }).click();
  await expect(r.getByRole('status')).toHaveText('Login link sent to new.chatter@test.local.');
  await r.getByRole('button', { name: 'Remove' }).click();
  await r.getByRole('button', { name: 'Cancel' }).click();
  await r.getByRole('button', { name: 'Remove' }).click();
  await r.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(row(page, 'new.chatter@test.local')).toHaveCount(0);
});

test('targets: save, validate, reset; notes template', async ({ page }) => {
  test.skip(!mock, 'changes settings: mock only (E2E_MOCK=1)');
  await visit(page, '/settings#targets');
  const form = main(page).getByRole('form', { name: 'Targets' });
  const view = form.getByLabel('Mass message view rate, minimum');
  await expect(view).toHaveValue('3');
  await view.fill('150');
  await form.getByRole('button', { name: 'Save targets' }).click();
  // Der Browser blockt Werte außerhalb der Grenzen schon vor dem Senden (der Server prüft zusätzlich).
  expect(await view.evaluate(el => (el as HTMLInputElement).validity.valid)).toBe(false);
  await expect(form.getByRole('status')).toHaveCount(0);
  await view.fill('0.5');
  await form.getByRole('button', { name: 'Save targets' }).click();
  await expect(form.getByRole('status')).toHaveText('Targets saved.');
  await visit(page, '/messages?range=7d');
  await expect(main(page).locator('.kpi', { hasText: 'View rate' })).toContainText('target 0.5 %');
  await visit(page, '/settings#targets');
  await main(page).getByRole('form', { name: 'Targets' }).getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(main(page).getByRole('form', { name: 'Targets' }).getByRole('status')).toHaveText('Targets saved.');
  await page.reload();
  await expect(main(page).getByRole('form', { name: 'Targets' }).getByLabel('Mass message view rate, minimum')).toHaveValue('3');

  const notes = main(page).getByRole('form', { name: 'Notes template' });
  const area = notes.getByLabel('Notes template');
  await area.fill(`${await area.inputValue()}\nPet / Haustier`);
  await notes.getByRole('button', { name: 'Save template' }).click();
  await expect(notes.getByRole('status')).toHaveText('Template saved.');
  // Notes-Abschnitt ist vorerst aus den Alerts raus (kommt später unter Work): Vorlage bleibt nach Neuladen gespeichert.
  await page.reload();
  await expect(main(page).getByRole('form', { name: 'Notes template' }).getByLabel('Notes template')).toHaveValue(/Pet \/ Haustier/);
});
