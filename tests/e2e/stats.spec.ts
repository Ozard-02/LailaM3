import { expect, login, loginWithPassword, openSettings, test } from './support';

test.describe('Listening stats', () => {
  test('opens from Home after a password login and switches windows', async ({ page }) => {
    await loginWithPassword(page, { remember: true });
    await page.getByRole('button', { name: 'Stats', exact: true }).click();

    const stats = page.getByTestId('stats-ready');
    await expect(stats).toBeVisible();
    await expect(stats.getByText('Top artists')).toBeVisible();
    await expect(stats.getByText('Aria North').first()).toBeVisible();
    await expect(page.getByTestId('stats-plays')).not.toHaveText('0');

    await page.getByRole('button', { name: 'Last 30 days' }).click();
    await expect(page.getByTestId('stats-plays')).toHaveText('96');
  });

  test('asks for the password when the native session is missing', async ({ page }) => {
    await login(page);
    await openSettings(page, 'Account');
    await page.getByRole('button', { name: 'Your listening' }).click();

    await expect(page.getByText('Server password')).toBeVisible();
    await page.getByPlaceholder('your password').fill('laila');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByTestId('stats-ready')).toBeVisible();
    await expect(page.getByTestId('stats-plays')).not.toHaveText('0');
  });

  test('merges precise Segue sessions and shows devices', async ({ page }) => {
    await loginWithPassword(page, { remember: true });
    await page.getByRole('button', { name: 'Stats', exact: true }).click();

    await expect(page.getByTestId('stats-ready')).toBeVisible();
    await expect(page.getByText(/precise plays from playback reports/)).toBeVisible();
    await expect(page.getByText('Devices')).toBeVisible();
    await expect(page.getByText('Laila · Tablet').first()).toBeVisible();
    await expect(page.getByText('Listening time', { exact: true })).toBeVisible();
  });

});
