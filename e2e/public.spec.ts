import { test, expect, MAX_LOAD_MS } from './fixtures';

// Läuft ohne Login: Login-Seite und Schutz der App-Seiten.
test('login page loads fast and switches login method', async ({ page }) => {
  const start = Date.now();
  await page.goto('/login', { waitUntil: 'load' });
  expect(Date.now() - start).toBeLessThan(MAX_LOAD_MS);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send login link' })).toBeVisible();
  await page.getByRole('button', { name: 'Password', exact: true }).click();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect.poll(() => formClipped(page)).toBe(false);
  await page.getByRole('button', { name: 'Email link' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  await expect.poll(() => formClipped(page)).toBe(false);
});

// Formular darf nicht abgeschnitten sein (Bug: fremde .stack-Regel machte es 10px hoch).
async function formClipped(page: import('@playwright/test').Page) {
  return page.locator('.login-card form').evaluate(form => {
    const box = form.getBoundingClientRect();
    const emailField = form.querySelector('input[type=email]')!.getBoundingClientRect();
    const submit = form.querySelector('button')!.getBoundingClientRect();
    return form.scrollHeight > form.clientHeight + 1 || emailField.bottom > box.bottom + 1 || submit.bottom > box.bottom + 1 || submit.top < emailField.bottom;
  });
}

for (const path of ['/', '/subs', '/welcome', '/chatter', '/traffic']) {
  test(`${path} redirects to login when signed out`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  });
}

test('sync API refuses anonymous calls', async ({ request }) => {
  const res = await request.post('/api/sync');
  expect(res.status()).toBe(401);
});
