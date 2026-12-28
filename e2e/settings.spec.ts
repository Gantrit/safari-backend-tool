import { createHmac } from 'node:crypto';
import { test, expect, hasLogin, mock, main, nav, signIn, visit, settled, MOCK_URL } from './fixtures';
import type { Page } from '@playwright/test';

// Settings: Einladen, Rollen, Seitenrechte, Zugang entziehen.
// Gegen die Live-Seite nur lesend (keine echten Einladungen); alles Ändernde läuft mit E2E_MOCK=1 gegen den Mock.
test.skip(!hasLogin, 'E2E_EMAIL / E2E_PASSWORD not set');

const row = (page: Page, email: string) => main(page).locator(`tr[data-email="${email}"]`);

async function isAdmin(page: Page) {
  await visit(page, '/subs');
  return (await nav(page).getByRole('link', { name: 'Settings' }).count()) > 0;
}

// Jeder Test beginnt mit frischen Testdaten, keiner braucht das Ergebnis eines anderen. Nacheinander, weil alle dieselbe Datenbank zurücksetzen.
test.beforeEach(async ({ request }) => {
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
  for (const p of ['Alerts', 'Checklists', 'Shift Reports', 'Scripts', 'Top Spenders', 'Notes', 'Creators', 'MM Plan', 'Overview', 'New Subs', 'Welcome Messages', 'Fan Priority', 'Chatters']) await form.getByLabel(p, { exact: true }).uncheck();
  await form.getByRole('button', { name: 'Send invite' }).click();
  await expect(status).toHaveText('Tick at least one page.');

  // Neue Person mit Traffic.
  await form.getByLabel('Name', { exact: true }).fill('New Chatter');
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
  await r.getByRole('button', { name: 'Save', exact: true }).click();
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
  await r.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(r.getByRole('status')).toHaveText('Saved');
  await cp.goto('/settings');
  await expect(cp).toHaveURL(/\/settings$/);
  await row(page, 'chatter@test.local').getByRole('radio', { name: 'Chatter' }).click();
  await row(page, 'chatter@test.local').getByRole('button', { name: 'Save', exact: true }).click();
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

test('fan notes API needs the right to a page with fans', async ({ browser, request }) => {
  test.skip(!mock, 'changes team rights: mock only (E2E_MOCK=1)');
  const chatter = await signIn(browser, 'chatter@test.local');
  const call = () => chatter.page.request.get('/api/fans/notes?account=101&fan=6001');
  expect((await call()).status()).toBe(200);
  await request.patch(`${MOCK_URL}/rest/v1/bt_team_members?email=eq.chatter@test.local`, { data: { pages: ['checklists'] } });
  expect((await call()).status()).toBe(403);
  await chatter.close();
});

test('rename, resend invite and remove a member', async ({ page }) => {
  test.skip(!mock, 'changes the team: mock only (E2E_MOCK=1)');
  await visit(page, '/settings');
  const r = row(page, 'chatter@test.local');
  await r.getByLabel('Name chatter@test.local', { exact: true }).fill('JC');
  await r.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(r.getByRole('status')).toHaveText('Saved');
  await r.getByRole('button', { name: 'Send login link' }).click();
  await expect(r.getByRole('status')).toHaveText('Login link sent to chatter@test.local.');
  await r.getByRole('button', { name: 'Remove' }).click();
  await r.getByRole('button', { name: 'Cancel' }).click();
  await r.getByRole('button', { name: 'Remove' }).click();
  await r.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(row(page, 'chatter@test.local')).toHaveCount(0);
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

test('create account with username and start password, sign in by username, change password, sign out', async ({ page, browser, request }) => {
  test.skip(!mock, 'creates logins: mock only (E2E_MOCK=1)');
  await visit(page, '/settings');
  const form = main(page).getByRole('form', { name: 'Invite someone' });
  const status = form.getByRole('status');
  await form.getByLabel('Email').fill('sky@test.local');
  await form.getByLabel('Name', { exact: true }).fill('Sky');
  await form.getByLabel('Username').fill('Bad Name');
  await form.getByLabel('Start password (optional)').fill('start-pass-1');
  await form.getByRole('button', { name: 'Create account' }).click();
  await expect(status).toContainText('Username: 2–32 characters');
  await form.getByLabel('Username').fill('chatter');
  await form.getByRole('button', { name: 'Create account' }).click();
  await expect(status).toHaveText('This username is already taken.');
  await form.getByLabel('Username').fill('Sky');
  await form.getByLabel('Start password (optional)').fill('short');
  await form.getByRole('button', { name: 'Create account' }).click();
  await expect(status).toHaveText('The password needs at least 8 characters.');
  await form.getByLabel('Start password (optional)').fill('start-pass-1');
  await form.getByRole('button', { name: 'Create account' }).click();
  await expect(status).toContainText('Account for sky@test.local is ready');
  const outbox = await (await request.get(`${MOCK_URL}/__mock/outbox`)).json();
  expect(outbox.at(-1)).toMatchObject({ type: 'created', email: 'sky@test.local' });
  await expect(row(page, 'sky@test.local').getByLabel('Username sky@test.local')).toHaveValue('sky');

  // Login mit Benutzername (Groß/Klein egal), Konto-Seite, Passwort ändern.
  const sky = await signIn(browser, 'SKY', 'start-pass-1');
  const sp = sky.page;
  await settled(sp);
  await sp.getByRole('link', { name: /My account/ }).click();
  await expect(sp).toHaveURL(/\/account$/);
  await expect(main(sp)).toContainText('sky@test.local');
  await expect(main(sp).locator('.account-facts')).toContainText('sky');
  const pw = main(sp).getByRole('form', { name: 'Change password' });
  await pw.getByLabel('New password', { exact: true }).fill('new-pass-22');
  await pw.getByLabel('Repeat new password').fill('new-pass-23');
  await pw.getByRole('button', { name: 'Save password' }).click();
  await expect(pw.getByRole('status')).toHaveText('The two passwords are not the same.');
  await pw.getByLabel('Repeat new password').fill('new-pass-22');
  await pw.getByRole('button', { name: 'Save password' }).click();
  await expect(pw.getByRole('status')).toHaveText('Password saved.');
  // Abmelden auf der Konto-Seite, altes Passwort gilt nicht mehr, neues schon.
  await main(sp).getByRole('button', { name: 'Sign out' }).click();
  await expect(sp).toHaveURL(/\/login$/);
  await sp.getByLabel('Email or username').fill('sky');
  await sp.getByLabel('Password', { exact: true }).fill('start-pass-1');
  await sp.getByRole('button', { name: 'Sign in' }).click();
  await expect(sp.getByRole('status')).toHaveText('Wrong username, email or password.');
  await sp.getByLabel('Password', { exact: true }).fill('new-pass-22');
  await sp.getByRole('button', { name: 'Sign in' }).click();
  await sp.waitForURL(url => !url.pathname.startsWith('/login'));
  await sky.close();
});

test('admin sets a password; forgot password emails only team members; reset link leads to set password', async ({ page, browser, request }) => {
  test.skip(!mock, 'changes passwords: mock only (E2E_MOCK=1)');
  await visit(page, '/settings');
  const r = row(page, 'chatter@test.local');
  await r.getByRole('button', { name: 'Set password' }).click();
  await r.getByLabel('New password chatter@test.local').fill('admin-set-9');
  await r.getByRole('button', { name: 'Save password' }).click();
  await expect(r.getByRole('status')).toContainText('New password saved for chatter@test.local');
  const chatter = await signIn(browser, 'chatter', 'admin-set-9');
  await chatter.close();

  // Passwort vergessen: Team-Mitglied per Benutzername → Reset-Mail; Fremde/Unbekannte → gleiche Antwort, keine Mail.
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] }, locale: 'en-GB', timezoneId: 'Europe/Berlin' });
  const lp = await ctx.newPage();
  await lp.goto('/login');
  await lp.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(lp.getByRole('heading', { name: 'Reset password' })).toBeVisible();
  const before = (await (await request.get(`${MOCK_URL}/__mock/outbox`)).json()).length;
  await lp.getByLabel('Email or username').fill('stranger@test.local');
  await lp.getByRole('button', { name: 'Send reset link' }).click();
  await expect(lp.getByRole('status')).toContainText('If this login belongs to the team');
  expect((await (await request.get(`${MOCK_URL}/__mock/outbox`)).json()).length).toBe(before);
  await lp.getByLabel('Email or username').fill('Chatter');
  await lp.getByRole('button', { name: 'Send reset link' }).click();
  await expect(lp.getByRole('status')).toContainText('If this login belongs to the team');
  const out = await (await request.get(`${MOCK_URL}/__mock/outbox`)).json();
  expect(out.at(-1)).toMatchObject({ type: 'recovery', email: 'chatter@test.local' });
  expect(out.at(-1).redirect_to).toMatch(/\/auth\/callback$/);

  // Link aus der Mail: Supabase leitet mit #access_token…&type=recovery auf /auth/callback → /auth/session → Passwort setzen.
  const users = await (await request.get(`${MOCK_URL}/auth/v1/admin/users?page=1&per_page=200`)).json();
  const id = users.users.find((u: { email: string }) => u.email === 'chatter@test.local').id;
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, email: 'chatter@test.local', role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 })}.mock`;
  await lp.goto(`/auth/callback#access_token=${token}&refresh_token=r-${id}&expires_in=3600&token_type=bearer&type=recovery`);
  await expect(lp).toHaveURL(/\/account\?set=password$/);
  await expect(main(lp).getByRole('alert')).toContainText('Set your password now');
  const form = main(lp).getByRole('form', { name: 'Set your password' });
  await form.getByLabel('New password', { exact: true }).fill('from-reset-5');
  await form.getByLabel('Repeat new password').fill('from-reset-5');
  await form.getByRole('button', { name: 'Save password' }).click();
  await expect(form.getByRole('status')).toHaveText('Password saved.');
  await form.getByRole('link', { name: 'Continue to the dashboard' }).click();
  await expect(lp).not.toHaveURL(/\/login|\/account/);
  await ctx.close();
});

test('hide a creator: gone from filters, data kept, show again', async ({ page }) => {
  test.skip(!mock, 'changes creators: mock only (E2E_MOCK=1)');
  await visit(page, '/settings#creators');
  const item = main(page).locator('#creators li', { hasText: 'Bravo' });
  await item.getByRole('button', { name: 'Hide' }).click();
  await expect(item).toContainText('hidden');
  await visit(page, '/subs');
  await expect(main(page).getByRole('link', { name: 'Bravo', exact: true })).toHaveCount(0);
  await expect(main(page).getByRole('link', { name: 'Alpha', exact: true }).first()).toBeVisible();
  await visit(page, '/settings#creators');
  await main(page).locator('#creators li', { hasText: 'Bravo' }).getByRole('button', { name: 'Show again' }).click();
  await expect(main(page).locator('#creators li', { hasText: 'Bravo' })).toContainText('shown');
});

test('Telegram bot: activate, connect a group, alert, done, note, disconnect', async ({ page, request }) => {
  test.skip(!mock, 'sends bot messages: mock only (E2E_MOCK=1)');
  type Call = { method: string; text?: string; chat_id?: number; reply_markup?: { inline_keyboard: { callback_data: string }[][] } };
  const calls = async (method: string) => ((await (await request.get(`${MOCK_URL}/__mock/telegram`)).json()).calls as Call[]).filter(c => c.method === method);
  const secret = createHmac('sha256', '1:mock').update('bt-telegram-webhook').digest('hex');
  const update = (body: object, header = secret) => request.post('/api/webhooks/telegram', { data: body, headers: { 'x-telegram-bot-api-secret-token': header } });
  const group = { id: -500, type: 'group', title: 'Chat Team' };
  const from = { first_name: 'Sky' };
  const om = async (type: string, payload: object) => {
    const raw = JSON.stringify({ type, payload });
    const ts = String(Date.now());
    const res = await request.post('/api/webhooks/onlymonster', { data: raw, headers: {
      'content-type': 'application/json', 'x-om-webhook-timestamp': ts, 'x-om-webhook-signature': createHmac('sha256', 'mock-om').update(`${ts}.${raw}`).digest('hex') } });
    expect(res.ok()).toBe(true);
  };

  await visit(page, '/settings');
  const card = main(page).locator('#telegram');
  await expect(card).toContainText('Token found for @SafariTestBot');
  await card.getByRole('button', { name: 'Activate bot' }).click();
  await expect(card).toContainText('@SafariTestBot is active.');
  await expect(card).toContainText('No live chat messages from OnlyMonsters');

  // Fremde: falscher Header wird abgewiesen, ein nicht verbundener Chat bekommt keine Daten, ein falscher Code verbindet nicht.
  expect((await update({ message: { message_id: 1, chat: group, from, text: '/open' } }, 'wrong')).status()).toBe(401);
  await update({ message: { message_id: 1, chat: group, from, text: '/open' } });
  await update({ message: { message_id: 2, chat: group, from, text: '/connect 0000000000' } });
  expect((await calls('sendMessage')).map(c => c.text)).toEqual([expect.stringContaining('not connected yet'), expect.stringContaining('wrong or expired')]);

  const code = await card.getByTestId('telegram-code').innerText();
  await update({ message: { message_id: 3, chat: group, from, text: code } });
  await visit(page, '/settings');
  const chat = card.getByRole('form', { name: 'Chat Team' });
  await expect(chat.getByLabel('Fan is waiting')).toBeChecked();
  await expect(chat.getByLabel('New sub')).not.toBeChecked();
  await chat.getByRole('button', { name: 'Send test' }).click();
  await expect(chat.getByRole('status')).toContainText('Test message sent.');
  await chat.getByLabel('New sub').check();
  await chat.getByRole('button', { name: 'Save' }).click();
  await expect(chat.getByRole('status')).toContainText('Saved.');
  await visit(page, '/settings');
  await expect(chat.getByLabel('New sub')).toBeChecked();

  // Verbunden „vor 20 Minuten“, damit der Fan aus den Testdaten (wartet seit 12 Min.) nach dem Verbinden geschrieben hat.
  await request.patch(`${MOCK_URL}/rest/v1/bt_telegram_chats?chat_id=eq.-500`, { data: { connected_at: new Date(Date.now() - 20 * 60_000).toISOString() } });
  const creator = (await (await request.get(`${MOCK_URL}/rest/v1/bt_creators?om_account_id=eq.101`)).json())[0];
  const account = { platform: creator.platform, platform_account_id: creator.platform_account_id };
  const tip = { fan_id: '6001', tip_id: 't1', amount_gross: 12.5, tipped_at: new Date().toISOString(), account };
  await om('fans.tip.received', tip);
  await om('fans.tip.received', tip);
  await expect.poll(async () => (await calls('sendMessage')).filter(c => c.text?.includes('Tip: $12.50')).length).toBe(1);
  await request.patch(`${MOCK_URL}/rest/v1/bt_sync_state?key=eq.telegram:sweep`, { data: { value: {} } });
  await om('chat.message', { account, message: { fan_id: '9999', fan_username: null, fan_custom_name: null, from_id: '1', created_at: new Date().toISOString() } });
  const waiting = async () => (await calls('sendMessage')).filter(c => c.reply_markup);
  await expect.poll(async () => (await waiting()).length).toBeGreaterThan(0);

  // Done in Telegram: Nachricht geändert, Fan verschwindet von der Alerts-Seite, Undo holt ihn zurück.
  const alerts = await (await request.get(`${MOCK_URL}/rest/v1/bt_telegram_alerts?fan_id=eq.5002`)).json();
  expect(alerts).toHaveLength(1);
  const [alert] = alerts;
  const rows = main(page).locator('#todo tr[data-type="reply"]');
  await visit(page, '/alerts?type=reply');
  const before = await rows.count();
  const press = (action: string) => update({ callback_query: { id: 'q', from, data: `${action}:${alert.id}`, message: { message_id: alert.message_id, chat: group } } });
  await press('done');
  expect((await calls('editMessageText')).at(-1)?.text).toContain('Done by Sky');
  await visit(page, '/alerts?type=reply');
  await expect(rows).toHaveCount(before - 1);
  await press('undo');
  await visit(page, '/alerts?type=reply');
  await expect(rows).toHaveCount(before);

  await update({ message: { message_id: 9, chat: group, from, text: '/note Likes hiking', reply_to_message: { message_id: alert.message_id } } });
  await visit(page, '/notes?src=manual');
  await expect(main(page)).toContainText('Likes hiking');
  await expect(main(page)).toContainText('Sky (Telegram)');

  await visit(page, '/settings');
  await expect(card).toContainText('OnlyMonsters sends chat messages live.');
  await chat.getByRole('button', { name: 'Disconnect' }).click();
  await expect(card).toContainText('No group connected yet.');
  const sent = (await calls('sendMessage')).length;
  const reads = async () => Number(await (await request.get(`${MOCK_URL}/__mock/reads?table=bt_telegram_chats`)).json());
  const readsBefore = await reads();
  await om('fans.tip.received', { ...tip, tip_id: 't2' });
  // Die Meldung läuft erst nach der Antwort: abwarten, bis sie nach verbundenen Gruppen gesucht hat, dann kurz auf eine (falsche) Nachricht.
  await expect.poll(reads).toBeGreaterThan(readsBefore);
  await page.waitForTimeout(200);
  expect((await calls('sendMessage')).length).toBe(sent);
});
