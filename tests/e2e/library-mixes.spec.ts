import { expect, loginWithPassword, test } from './support';

test('shows the empty Mixes filter, generates mixes and keeps them out of Playlists', async ({
  page,
}) => {
  await loginWithPassword(page, { remember: true });
  await page.getByRole('button', { name: 'Library' }).click();
  await page.getByRole('button', { name: 'Mixes', exact: true }).click();
  await expect(page.getByText('No mixes yet')).toBeVisible();

  await page.getByRole('button', { name: 'Playlists', exact: true }).click();
  await expect(page.getByText('No mixes yet')).toHaveCount(0);

  await page.getByRole('button', { name: 'Mixes', exact: true }).click();
  await page.getByRole('button', { name: 'Generate mixes', exact: true }).click();

  await expect(
    page.getByRole('button', { name: 'Open playlist Morning' }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Open playlist On Repeat' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open playlist Rediscover' })).toBeVisible();

  await page.getByRole('button', { name: 'Playlists', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Open playlist Morning' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Open playlist On Repeat' }),
  ).toHaveCount(0);
});
