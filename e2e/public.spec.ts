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
  await page.getByRole('button', { name: 'Email link' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
});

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
