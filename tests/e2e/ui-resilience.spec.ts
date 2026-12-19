import type { Page } from '@playwright/test';
import { expect, login, openSettings, test } from './support';

async function playFirstTrack(page: Page) {
  await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
  await expect(page.getByTestId('artwork-cover-0').first()).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  await expect(page.getByRole('button', { name: /Now playing: First Light/ })).toBeVisible();
}

async function openPlayer(page: Page) {
  const mini = page.getByRole('button', { name: /Now playing: / }).first();
  await expect(mini).toBeVisible();
  // The label includes the current title; clicking opens whichever track is
  // playing (auto-advance may already have moved on in a long test run).
  await mini.click();
  await expect(page.getByTestId('player-sheet')).toHaveAttribute('aria-modal', 'true');
  await page.waitForTimeout(900);
}

async function expectInsideViewport(page: Page, label: string, width: number, height: number, scope: 'sheet' | 'overlay') {
  const root = page.getByTestId(scope === 'overlay' ? 'player-morph-overlay' : 'player-sheet');
  const button = root.getByRole('button', { name: label, exact: true });
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  expect(box, `${label} should have a box`).not.toBeNull();
  expect(box!.x, `${label} left`).toBeGreaterThanOrEqual(-1);
  expect(box!.y, `${label} top`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${label} right`).toBeLessThanOrEqual(width + 1);
  expect(box!.y + box!.height, `${label} bottom`).toBeLessThanOrEqual(height + 1);
}

test('keeps the overlay play control visible and clickable after rotating the open player', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await playFirstTrack(page);
  await openPlayer(page);

  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(350);

  const pause = page
    .getByTestId('player-morph-overlay')
    .getByRole('button', { name: 'Pause', exact: true });
  await expect(pause).toBeVisible();
  const box = await pause.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(390);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(844);

  // The visible overlay button must be the one that receives the click.
  await pause.click();
  await expect(
    page
      .getByTestId('player-morph-overlay')
      .getByRole('button', { name: 'Play', exact: true }),
  ).toBeVisible();
});

test('fits every player control on cover-size and short landscape windows', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 400 });
  await login(page);
  await playFirstTrack(page);
  await openPlayer(page);

  await expectInsideViewport(page, 'Pause', 360, 400, 'overlay');
  for (const label of ['Shuffle', 'Previous track', 'Next track', 'Repeat mode']) {
    await expectInsideViewport(page, label, 360, 400, 'sheet');
  }
  // Short modes move Queue into the top bar; it opens the queue sheet there.
  const queueButton = page
    .getByTestId('player-sheet')
    .getByRole('button', { name: 'Open queue', exact: true });
  await expectInsideViewport(page, 'Open queue', 360, 400, 'sheet');
  await queueButton.click();
  await expect(page.getByTestId('queue-sheet')).not.toHaveAttribute('aria-hidden', 'true');
  await expect(page.getByTestId('queue-sheet').getByRole('button', { name: 'Close queue' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);

  await page.setViewportSize({ width: 568, height: 320 });
  await page.waitForTimeout(400);
  await expectInsideViewport(page, 'Pause', 568, 320, 'overlay');
  for (const label of ['Shuffle', 'Previous track', 'Next track', 'Repeat mode']) {
    await expectInsideViewport(page, label, 568, 320, 'sheet');
  }
  await expectInsideViewport(page, 'Open queue', 568, 320, 'sheet');
});

test('rotation keeps the mini player mounted and does not refetch visible covers', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await playFirstTrack(page);
  await page.getByRole('button', { name: 'Library' }).first().click();
  await expect(page.getByRole('button', { name: /A Quiet Place by/ }).first()).toBeVisible();
  await page.waitForTimeout(900);

  await page.evaluate(() => {
    const mini = [...document.querySelectorAll('[role="button"]')].find((element) =>
      (element.getAttribute('aria-label') ?? '').startsWith('Now playing:'),
    );
    if (mini) {
      mini.setAttribute('data-audit-mini', '1');
      (window as unknown as { __auditMini?: Element }).__auditMini = mini;
    }
  });

  const coverRequests: string[] = [];
  page.on('request', (request) => {
    if (/getCoverArt/i.test(request.url())) coverRequests.push(request.url());
  });

  await page.setViewportSize({ width: 844, height: 390 });
  await expect
    .poll(async () => {
      const first = page.locator('[data-testid^="album-card-"]').first();
      const box = await first.boundingBox();
      return box ? Math.round(box.width) : 0;
    })
    .toBeLessThan(170);
  await page.waitForTimeout(900);

  // Library cards are 171→166px wide and share the 384px bucket, so none may
  // refetch. The hidden full-player cover may legitimately pick a smaller
  // bucket when its landscape artwork size changes (it is not part of the
  // visible library grid).
  expect(coverRequests.filter((url) => /[?&]size=384\b/.test(url))).toEqual([]);
  const sameNode = await page.evaluate(() => {
    const marker = (window as unknown as { __auditMini?: Element }).__auditMini;
    return Boolean(marker && document.contains(marker));
  });
  expect(sameNode).toBe(true);
});

test('keeps a Settings draft and two-pane layout across rotation, including Z Flip unfolded width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 1280 });
  await login(page);
  await openSettings(page, 'Appearance');
  await expect(page.getByRole('heading', { name: 'Appearance', level: 1 })).toBeVisible();
  const hex = page.getByLabel('Custom accent hex colour');
  await hex.fill('#12AB34');

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole('button', { name: 'Back to settings' })).toHaveCount(0);
  await expect(page.getByTestId('settings-hub')).toBeVisible();
  await expect(hex).toHaveValue('#12AB34');

  // Z Flip 7 unfolded landscape is ~960dp wide; it should get two-pane too.
  await page.setViewportSize({ width: 960, height: 411 });
  await expect(page.getByTestId('settings-hub')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to settings' })).toHaveCount(0);
  await expect(hex).toHaveValue('#12AB34');

  const lilac = page.getByRole('button', { name: 'Lilac', exact: true });
  await expect(lilac).toBeVisible();
  await lilac.click();
  await expect(lilac).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Purple', exact: true })).toHaveCount(0);
});

test('keeps keyboard focus on the selected Settings category in two-pane mode', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const row = page.getByTestId('settings-hub-row-appearance');
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Appearance', level: 2 })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid')))
    .toBe('settings-hub-row-appearance');
});

test('keeps soft player controls visible on the light theme', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'laila.settings',
      JSON.stringify({ state: { themePreference: 'light' }, version: 0 }),
    );
  });
  await login(page);
  await playFirstTrack(page);
  await openPlayer(page);
  const close = page
    .getByTestId('player-sheet')
    .getByRole('button', { name: 'Close player' })
    .first();
  const surface = await close.evaluate((element) => {
    // PressableScale applies the visual surface to its inner animated view;
    // on web the outer button also contains an invisible hit-slop child.
    const visual = element.lastElementChild ?? element;
    const style = getComputedStyle(visual);
    return { background: style.backgroundColor, border: style.borderTopWidth };
  });
  expect(surface.background).not.toBe('rgba(0, 0, 0, 0)');
  expect(surface.border).not.toBe('0px');
});

test('keeps the floating mini-player pill with a progress rail on phones', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await playFirstTrack(page);

  const mini = page.getByTestId('mini-player');
  const pill = page.getByTestId('mini-player-pill');
  await expect(mini).toBeVisible();
  await expect(pill).toBeVisible();
  await expect(page.getByTestId('mini-swipe-hint')).toHaveCount(0);
  const pillBox = await pill.boundingBox();
  expect(pillBox?.x).toBeCloseTo(10, 0);
  expect(pillBox?.y).toBeCloseTo(844 - 10 - 62 - 10 - 60, 0);
  expect(pillBox?.width).toBeCloseTo(370, 0);
  expect(pillBox?.height).toBeCloseTo(60, 0);
  await expect(
    mini.getByRole('button', { name: /Now playing: First Light/ }),
  ).toHaveAttribute('aria-label', /swipe left or right/);
  const progress = await mini.getByTestId('compact-playback-progress').boundingBox();
  expect(progress?.width ?? 0).toBeGreaterThan(200);

  // Swipe left inside the pill still skips to the next track.
  const box = await mini.boundingBox();
  if (!box) return;
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: /Now playing: Slow Motion/ })).toBeVisible();
});

test('keeps the floating pill on medium, wide and short-wide windows', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page);
  await playFirstTrack(page);

  const pill = page.getByTestId('mini-player-pill');
  await expect(pill).toBeVisible();
  await expect(page.getByTestId('mini-swipe-hint')).toHaveCount(0);
  await expect(page.getByTestId('now-playing-bar')).toHaveCount(0);
  const wide = await pill.boundingBox();
  expect(wide?.width).toBeCloseTo(720, 0);
  expect(wide?.height).toBeCloseTo(74, 0);
  expect(wide?.x).toBeCloseTo(318, 0);
  expect(wide?.y).toBeCloseTo(800 - 10 - 10 - 74, 0);

  await page.setViewportSize({ width: 800, height: 1280 });
  await expect(pill).toBeVisible();
  const medium = await pill.boundingBox();
  expect(medium?.width).toBeCloseTo(520, 0);
  expect(medium?.height).toBeCloseTo(60, 0);
  expect(medium?.x).toBeCloseTo(178, 0);

  // Z Flip unfolded landscape keeps the floating pill, no docked bar.
  await page.setViewportSize({ width: 960, height: 411 });
  await expect(pill).toBeVisible();
  const shortWide = await pill.boundingBox();
  expect(shortWide?.width).toBeCloseTo(720, 0);
  expect(shortWide?.height).toBeCloseTo(74, 0);
  expect(shortWide?.y).toBeCloseTo(411 - 10 - 10 - 74, 0);
  await expect(page.getByTestId('now-playing-bar')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(pill).toBeVisible();
  const phone = await pill.boundingBox();
  expect(phone?.width).toBeCloseTo(370, 0);
  expect(phone?.x).toBeCloseTo(10, 0);
});

test('uses the radius ladder for artwork, cards and sheets', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
  const artwork = page.locator('[data-testid^="artwork-"]').first();
  await expect(artwork).toBeVisible();
  expect(await artwork.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('10px');

  await page.getByRole('button', { name: 'More album options' }).click();
  await expect(page.getByRole('button', { name: 'Add album to next' })).toBeVisible();
  const sheetRadius = await page.evaluate(() => {
    const node = [...document.querySelectorAll('*')].find(
      (element) => getComputedStyle(element).borderTopLeftRadius === '22px',
    );
    return node ? getComputedStyle(node).borderTopLeftRadius : null;
  });
  expect(sheetRadius).toBe('22px');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Add album to next' })).toHaveCount(0);

  await openSettings(page, 'Appearance');
  const card = page.getByTestId('theme-preference');
  await expect(card).toBeVisible();
  expect(await card.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('16px');
});
