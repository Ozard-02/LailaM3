import { expect, login, openSettings, test } from './support';

test('navigates the settings hub on a phone @mobile', async ({ page }) => {
  await login(page);
  await openSettings(page);

  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  for (const title of [
    'Account',
    'Playback',
    'Downloads and storage',
    'Appearance',
    'Gestures',
    'About',
  ]) {
    await expect(page.getByRole('button', { name: title, exact: true })).toBeVisible();
  }

  await page.getByRole('button', { name: 'Appearance', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Appearance', level: 1 })).toBeVisible();
  const rounded = page.getByRole('button', { name: 'Rounded', exact: true });
  await rounded.click();
  await expect(rounded).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Back to settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Playback', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Playback', level: 1 })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Continue with radio' })).toBeVisible();
});
