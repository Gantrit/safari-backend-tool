import { test, expect, hasLogin } from './fixtures';

test('sign out returns to login', async ({ page }) => {
  test.skip(!hasLogin, 'E2E_EMAIL / E2E_PASSWORD not set');
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/subs');
  await expect(page).toHaveURL(/\/login$/);
});
