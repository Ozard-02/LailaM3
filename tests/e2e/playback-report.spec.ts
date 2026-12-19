import type { APIRequestContext } from '@playwright/test';
import { expect, loginWithPassword, mockServerUrl, test } from './support';

interface PlaybackReport {
  mediaId: string | null;
  state: string | null;
  positionMs: number;
  ignoreScrobble: boolean;
}

async function reports(request: APIRequestContext) {
  const response = await request.get(`${mockServerUrl()}/__reports`);
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as { reports: PlaybackReport[] };
  return body.reports;
}

test.describe('Playback reports', () => {
  test('sends timeline states to Navidrome without changing the scrobble path', async ({
    page,
    request,
  }) => {
    await loginWithPassword(page, { remember: true });
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();

    const pause = page.getByRole('button', { name: 'Pause', exact: true }).first();
    await expect(pause).toBeVisible();
    await page.waitForTimeout(700);
    await pause.click();

    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    const player = page.getByTestId('player-sheet');
    await expect(player).toBeVisible();
    await player.getByRole('button', { name: 'Play', exact: true }).click();
    await page.waitForTimeout(400);
    await player.getByRole('button', { name: 'Next track', exact: true }).click();

    await expect
      .poll(async () => (await reports(request)).map((report) => report.state))
      .toEqual(
        expect.arrayContaining(['starting', 'playing', 'paused', 'stopped']),
      );

    const all = await reports(request);
    expect(all.some((report) => report.ignoreScrobble)).toBe(true);
    expect(all.some((report) => report.mediaId === 'song-al-0-0')).toBe(true);
    expect(all.some((report) => report.positionMs > 0)).toBe(true);
  });
});
