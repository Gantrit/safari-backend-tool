import { test, expect, hasLogin, mock, main, nav, berlinDay, signIn, visit, clickAndWait, settled, MOCK_URL } from './fixtures';

// Tests, die etwas speichern: nur gegen die Testdaten, nie live. Sie laufen gleichzeitig, deshalb ändert jeder nur eigene Einträge.
test.skip(!hasLogin || !mock, 'writes data: mock only (npm run e2e:mock)');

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
  }).toPass({ timeout: 30_000 });
  // Der Cron ist ohne Secret gesperrt und füllt mit Secret die übrigen Fans.
  expect((await request.get('/api/cron/fan-names')).status()).toBe(401);
  const run = await request.get('/api/cron/fan-names', { headers: { authorization: 'Bearer mock' }, timeout: 30_000 });
  expect(run.status()).toBe(200);
  expect(await run.json()).toMatchObject({ open: 0, errors: [] });
});

test('Creators: write a note on a fan, see it in the list, delete it', async ({ page }) => {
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

test('MM Plan: plan a message, track the sent one, approve the week, import from the sheet', async ({ page }) => {
  const yesterday = berlinDay(-1);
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

test('Checklists: day navigation, tick and untick, edit the list', async ({ page }) => {
  await visit(page, '/checklists');
  await expect(nav(page).getByRole('link', { name: 'Checklists', exact: true })).toHaveAttribute('aria-current', 'page');
  const steps = main(page).locator('.week-nav .segmented');
  await clickAndWait(page, steps.getByRole('link', { name: 'Day before', exact: true }), 'checklists → day before');
  await clickAndWait(page, steps.getByRole('link', { name: 'Today', exact: true }), 'checklists → today');

  // Fester Kalendertag: zwischen 23 und 24 Uhr ist „Today“ im Winter schon der nächste Schichttag, die Testdaten liegen auf dem Kalendertag.
  await visit(page, `/checklists?d=${berlinDay()}`);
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
  await visit(page, `/checklists?d=${berlinDay(2)}`);
  await expect(main(page).locator('[data-section="start"]').getByLabel('Open chats checked')).toBeDisabled();
  // Chatter-Liste mit Stand pro Person
  await clickAndWait(page, main(page).locator('.filters a', { hasText: 'Chatter list' }), 'checklists → chatter list');
  await expect(main(page).locator('#chatter-progress tr[data-person="chatter@test.local"]')).toContainText('0/1');
});

test('Shift Reports: write, duplicate is refused, edit, filter, delete', async ({ page, problems }) => {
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
  await expect(form.getByRole('alert')).toHaveText('PPVs unlocked cannot be more than PPVs sent.');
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

test('Scripts: admin adds, edits, hides; chatter only reads', async ({ page, browser, problems }) => {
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
  const chatter = await signIn(browser, 'chatter@test.local');
  const cp = chatter.page;
  await cp.goto('/scripts');
  await expect(cp.locator('[data-script="e1"]')).toBeVisible();
  await expect(cp.locator('.script-card', { hasText: /hidden|My edited script/ })).toHaveCount(0);
  await expect(cp.getByRole('button', { name: 'New script' })).toHaveCount(0);
  const res = await cp.request.post('/api/scripts', { data: { action: 'script-active', id: 'e1', active: false } });
  expect(res.status()).toBe(403);
  await chatter.close();
  expect(problems.list.filter(p => !p.includes('400'))).toEqual([]);
  problems.list.length = 0; // die 400 der Preisprüfung ist gewollt
});

test('MM Plan: delete asks first', async ({ page }) => {
  const day = berlinDay(28);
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
  // Nur /traffic liest diese Tabelle, damit parallele Tests nicht betroffen sind.
  const fail = (table: string) => page.request.get(`${MOCK_URL}/__mock/fail${table && `?table=${table}`}`);
  try {
    await fail('link_clicks');
    await page.goto('/traffic');
    await expect(main(page).getByRole('heading', { name: 'This page could not be loaded' })).toBeVisible();
    await expect(nav(page)).toBeVisible();
  } finally { await fail(''); }
  await main(page).getByRole('button', { name: 'Try again' }).click();
  await expect(main(page).getByRole('heading', { level: 1 }).first()).not.toHaveText('This page could not be loaded', { timeout: 15_000 });
  await expect(main(page).locator('.card').first()).toBeVisible();
  // Der Fehler war gewollt.
  problems.list.length = 0;
});
