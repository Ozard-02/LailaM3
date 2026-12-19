import type { Page } from '@playwright/test';
import { expect, login, loginWithPassword, mockServerUrl, openSettings, test } from './support';

/** Queue and up-next contents from the persisted player store; no UI dependency. */
function queueState(page: Page) {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('laila.player');
    if (!raw) return { queue: [] as string[], upNext: [] as string[] };
    const state = JSON.parse(raw).state.queueState;
    return {
      queue: state.queue.map((track: { title: string }) => track.title) as string[],
      upNext: state.upNext.map((track: { title: string }) => track.title) as string[],
    };
  });
}

async function setTrashPlaylist(page: Page) {
  await openSettings(page, 'Gestures');
  await page.getByRole('button', { name: 'Trash playlist', exact: true }).click();
  await page.getByRole('button', { name: /Evening/ }).click();
  await expect(
    page.getByRole('button', { name: 'Trash playlist', exact: true }),
  ).toContainText('Evening');
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Home' })).toBeVisible();
}

test.describe('Laila web app', () => {
  test('signs in and shows the library @smoke', async ({ page }) => {
    await login(page);
    await expect(page.getByText('Recently played').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /A Quiet Place by/ }).first()).toBeVisible();
  });

  test('adds the same account to multiple servers and reports per-server results @both', async ({
    page,
  }) => {
    await page.goto('/login');
    await page
      .getByRole('button', { name: 'Use the same account on multiple servers', exact: true })
      .click();
    await expect(page.getByRole('heading', { name: 'Multiple servers' })).toBeVisible();
    const card = page.getByTestId('multi-login-card');
    await card.getByLabel('Username').fill('laila');
    await card.getByLabel('Password').fill('test-password');
    await card.getByLabel('Server URL', { exact: true }).fill(mockServerUrl());
    await card.getByRole('button', { name: 'Add another server', exact: true }).click();
    await card.getByLabel('Server URL 2', { exact: true }).fill('http://127.0.0.1:9');
    await card.getByRole('button', { name: 'Connect to servers', exact: true }).click();
    await expect(card.getByText(/Connected to 1 of 2 servers/)).toBeVisible();
    await expect(card.getByText(/127\.0\.0\.1:9/)).toBeVisible();
  });

  test('opens a smart playlist from the Home pills', async ({ page }) => {
    await login(page);
    await expect(page.getByText('Smart', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Top played', exact: true }).click();
    await expect(page).toHaveURL(/\/playlist\/pl-smart-top/);
    await expect(page.getByText('Laila · Top played', { exact: true })).toBeVisible();
  });

  test('opens an album and plays a track @smoke', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await expect(page.getByText('Album', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await expect(page.getByRole('button', { name: /Now playing: First Light/ })).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => navigator.mediaSession?.metadata?.title ?? null),
      )
      .toBe('First Light');
    await expect
      .poll(() => page.evaluate(() => navigator.mediaSession?.playbackState ?? null))
      .toBe('playing');
  });

  test('searches the library from the library tab @smoke', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Library' }).click();
    const searchField = page.getByPlaceholder('Search your library');
    await expect(searchField).toBeVisible();

    // The grid used the full window width, so cards overlapped on layouts with
    // a sidebar. Check the first visible row does not intersect or overflow.
    const cards = page.locator('[data-testid^="album-card-"]:visible');
    await expect(cards.first()).toBeVisible();
    const rects = await cards.evaluateAll((nodes) =>
      nodes.slice(0, 12).map((node) => {
        const r = node.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      }),
    );
    expect(rects.length).toBeGreaterThan(3);
    const row = rects.filter((r) => Math.abs(r.y - rects[0]!.y) < 8);
    for (let i = 1; i < row.length; i += 1) {
      expect(row[i]!.x).toBeGreaterThanOrEqual(row[i - 1]!.x + row[i - 1]!.w - 2);
    }
    const viewport = page.viewportSize()?.width ?? 1440;
    expect(Math.max(...rects.map((r) => r.x + r.w))).toBeLessThanOrEqual(viewport + 2);

    await searchField.fill('Quiet');
    await expect(page.getByText('Albums', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /A Quiet Place by/ }).first()).toBeVisible();
    await page.getByPlaceholder('Search your library').fill('Blue');
    await expect(page.getByText('Songs', { exact: true })).toBeVisible();
    await expect(page.getByText('First Light').first()).toBeVisible();
    await page.getByRole('button', { name: 'Clear library search' }).click();
    await expect(page.getByPlaceholder('Search your library')).toHaveValue('');
    await expect(page.getByRole('button', { name: /A Quiet Place by/ }).first()).toBeVisible();
  });

  test('keeps Library search focus across query changes and restores complete results @both', async ({
    page,
  }) => {
    await login(page);
    await page.getByRole('button', { name: 'Library' }).click();
    const searchField = page.getByPlaceholder('Search your library');
    await expect(searchField).toBeVisible();
    await searchField.focus();
    await page.evaluate(() => {
      const input = document.querySelector('input[placeholder="Search your library"]');
      (window as unknown as { __librarySearch?: Element | null }).__librarySearch = input;
    });

    // The first character switches browse→search; the input must stay the same
    // node and keep focus so the Android keyboard does not close.
    await page.keyboard.type('Q');
    await expect(searchField).toBeFocused();
    await expect(searchField).toHaveValue('Q');
    expect(
      await page.evaluate(() => {
        const input = document.querySelector('input[placeholder="Search your library"]');
        return (
          input ===
          (window as unknown as { __librarySearch?: Element | null }).__librarySearch
        );
      }),
    ).toBe(true);

    await page.keyboard.type('uiet');
    await expect(searchField).toHaveValue('Quiet');
    await expect(page.getByRole('button', { name: /A Quiet Place by/ }).first()).toBeVisible();
    await expect(page.getByText('First Light').first()).toBeVisible();
    expect(await searchField.evaluate((el) => el === document.activeElement)).toBe(true);

    // Clearing back to browse must also keep the same input focused.
    for (let index = 0; index < 5; index += 1) await page.keyboard.press('Backspace');
    await expect(searchField).toHaveValue('');
    expect(await searchField.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(
      await page.evaluate(() => {
        const input = document.querySelector('input[placeholder="Search your library"]');
        return (
          input ===
          (window as unknown as { __librarySearch?: Element | null }).__librarySearch
        );
      }),
    ).toBe(true);

    // Reopening Library with a previous query shows the full cached result set
    // immediately instead of a partial albums-only render for ~320 ms.
    await page.keyboard.type('Quiet');
    await expect(page.getByText('First Light').first()).toBeVisible();
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      const w = window as unknown as {
        __searchSnapshots?: { value: string; songs: boolean }[];
        __searchObserver?: MutationObserver;
      };
      w.__searchSnapshots = [];
      const record = () => {
        const input = document.querySelector(
          'input[placeholder="Search your library"]',
        ) as HTMLInputElement | null;
        if (!input) return;
        const text = document.querySelector('[role="main"]')?.textContent ?? '';
        w.__searchSnapshots!.push({ value: input.value, songs: text.includes('Songs') });
      };
      const observer = new MutationObserver(record);
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      w.__searchObserver = observer;
      record();
    });
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await expect(searchField).toHaveValue('Quiet');
    await expect(page.getByText('First Light').first()).toBeVisible();
    const snapshots = await page.evaluate(() => {
      const w = window as unknown as {
        __searchSnapshots?: { value: string; songs: boolean }[];
        __searchObserver?: MutationObserver;
      };
      w.__searchObserver?.disconnect();
      return w.__searchSnapshots ?? [];
    });
    expect(snapshots.some((sample) => sample.value === 'Quiet')).toBe(true);
    expect(snapshots.filter((sample) => sample.value === 'Quiet' && !sample.songs)).toEqual([]);
  });

  test('swipes and opens the menu on a Library search track @both', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Library' }).click();
    await page.getByPlaceholder('Search your library').fill('Blue');
    const rows = page.getByRole('button', { name: /^Play .* by / });
    await expect(rows.first()).toBeVisible();
    await expect.poll(() => rows.count()).toBeGreaterThan(1);

    // Swipe right (Add to next) on the first song row.
    const first = await rows.first().boundingBox();
    expect(first).not.toBeNull();
    const firstY = first!.y + first!.height / 2;
    await page.mouse.move(first!.x + first!.width * 0.2, firstY);
    await page.mouse.down();
    await page.mouse.move(first!.x + first!.width * 0.85, firstY, { steps: 10 });
    await page.mouse.up();
    await expect.poll(async () => (await queueState(page)).upNext.length).toBeGreaterThan(0);
    await expect.poll(async () => (await queueState(page)).queue.length).toBe(0);

    // Long press another row for the per-track menu.
    const second = await rows.nth(1).boundingBox();
    expect(second).not.toBeNull();
    await page.mouse.move(second!.x + second!.width / 2, second!.y + second!.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(400);
    await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Add to queue' })).toBeVisible();
    await page.getByRole('button', { name: 'Add to queue' }).click();
    await expect.poll(async () => (await queueState(page)).queue.length).toBe(1);
  });

  test('supports keyboard search, shortcuts, space and escape', async ({ page }) => {
    await login(page);
    await page.keyboard.press('Shift+/');
    await expect(page.getByRole('heading', { name: 'Keyboard shortcuts' })).toBeVisible();
    await expect(page.getByText('Play / pause')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Keyboard shortcuts' })).toHaveCount(0);

    // Navigating by button moves focus to the main landmark; '/' then reaches
    // the Library search field from there.
    await page.getByRole('button', { name: 'Library' }).first().click();
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe(
      'main-content',
    );
    await page.keyboard.press('/');
    await expect(
      page.getByPlaceholder('Search your library'),
    ).toBeFocused();
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await expect(page.getByRole('button', { name: 'Close player' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Close player' })).toHaveCount(0);
    await page.getByText('A Quiet Place', { exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await page.keyboard.press(' ');
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toHaveCount(0);
  });

  test('exposes heading levels, a skip link and a visible focus ring', async ({ page }) => {
    await login(page);
    await page.keyboard.press('Tab');
    const style = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null;
      if (!element) return null;
      const computed = getComputedStyle(element);
      return {
        outline: computed.outlineStyle,
        width: computed.outlineWidth,
        label: element.getAttribute('aria-label') ?? element.textContent,
      };
    });
    expect(style?.label).toBeTruthy();
    expect(style?.outline).not.toBe('none');
    expect(style?.width).not.toBe('0px');

    const skip = page.getByRole('link', { name: 'Skip to content' });
    await skip.focus();
    await expect(skip).toBeVisible();
    await page.keyboard.press('Enter');
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.id))
      .toBe('main-content');

    await expect(
      page.getByRole('heading', { name: /Good |Late night/, level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Recently played', level: 2 }).first(),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Library' }).click();
    await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  });

  test('steps tracks, seeks and handles Space and F from the keyboard', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await expect(page.getByRole('button', { name: /Now playing: First Light/ })).toBeVisible();

    await page.keyboard.press('n');
    await expect(page.getByRole('button', { name: /Now playing: Slow Motion/ })).toBeVisible();
    await page.keyboard.press('p');
    await expect(page.getByRole('button', { name: /Now playing: First Light/ })).toBeVisible();

    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.waitForTimeout(900);
    const slider = page
      .getByTestId('player-sheet')
      .getByRole('slider', { name: 'Playback position' });
    await slider.focus();
    const before = Number(await slider.getAttribute('aria-valuenow'));
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(async () => Number(await slider.getAttribute('aria-valuenow')))
      .toBeGreaterThan(before);

    await page
      .getByTestId('player-sheet')
      .getByRole('button', { name: 'Next track' })
      .click();
    await expect(page.getByTestId('player-sheet').getByText('Slow Motion').first()).toBeVisible();

    await page.keyboard.press(' ');
    await expect(
      page
        .getByTestId('player-sheet')
        .getByRole('button', { name: 'Play', exact: true })
        .first(),
    ).toBeVisible();
    await expect(page.getByTestId('player-sheet').getByText('Slow Motion').first()).toBeVisible();

    await page.getByRole('button', { name: 'Close player' }).click();
    await expect(page.getByRole('button', { name: 'Close player' })).toHaveCount(0);
    await page.keyboard.press('f');
    await expect(page.getByRole('button', { name: 'Close player' })).toBeVisible();
    await page.keyboard.press('f');
    await expect(page.getByRole('button', { name: 'Close player' })).toHaveCount(0);
  });

  test('traps focus, restores it on close and re-opens from the pill @smoke', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    const mini = page.getByRole('button', { name: /Now playing: First Light/ });
    await expect(page.getByTestId('player-sheet')).toHaveAttribute('inert', '');
    await mini.click();
    await expect(page.getByTestId('player-sheet')).not.toHaveAttribute('inert', '');
    await expect(page.getByRole('button', { name: 'Close player' })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label')))
      .toBe('Close player');

    for (let index = 0; index < 25; index += 1) await page.keyboard.press('Tab');
    const inside = await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[data-testid="player-sheet"]')),
    );
    expect(inside).toBe(true);

    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Close player' })).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''))
      .toContain('Now playing');

    await mini.click();
    await expect(page.getByRole('button', { name: 'Close player' })).toBeVisible();
    await page.getByRole('button', { name: 'Close player' }).click();
    await expect(page.getByRole('button', { name: 'Close player' })).toHaveCount(0);

    // A parked morph overlay must not stay interactive: this tap has to open
    // the player again. While it was stale the invisible cover/play buttons
    // took the tap and toggled playback instead.
    await mini.click();
    await expect(page.getByRole('button', { name: 'Close player' })).toBeVisible();
    expect(await page.evaluate(() => navigator.mediaSession?.playbackState ?? null)).toBe(
      'playing',
    );
  });

  test('does not clip the bottom tab labels @mobile', async ({ page }) => {
    await login(page);
    const label = page.getByText('Library', { exact: true }).last();
    await expect(label).toBeVisible();
    const box = await label.boundingBox();
    expect(box).not.toBeNull();
    // The label must span the tab width; a content-sized text used to wrap
    // "LIBRARY" and hide the final Y under the pill.
    expect(box!.width).toBeGreaterThan(50);
  });

  test('keeps reverse-proxy headers and pings a saved server', async ({ page }) => {
    await page.goto('/login');
    await page.getByPlaceholder('https://music.example.com').fill(mockServerUrl());
    await page.getByPlaceholder('your username').fill('laila');
    await page.getByPlaceholder('paste your API key').fill('test-key');
    await page.getByRole('button', { name: 'Proxy headers' }).click();
    await page.getByLabel('Header 1 name').fill('X-Auth-Request-User');
    await page.getByLabel('Header 1 value').fill('laila');
    await page.getByRole('button', { name: 'Remember this server' }).click();
    const pingRequest = page.waitForRequest((request) => request.url().includes('/rest/ping'));
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    expect((await pingRequest).headers()['x-auth-request-user']).toBe('laila');
    await expect(page.getByRole('button', { name: 'Home' })).toBeVisible();

    await openSettings(page, 'Account');
    await page.getByRole('button', { name: 'Servers and networks' }).click();
    await expect(page.getByText(/1 proxy headers/)).toBeVisible();
    await page.getByRole('button', { name: /Edit proxy headers/ }).click();
    await expect(page.getByLabel('Header 1 name')).toHaveValue('X-Auth-Request-User');
    await expect(page.getByLabel('Header 1 value')).toHaveValue('laila');
    await page.getByRole('button', { name: /^Test / }).click();
    await expect(page.getByText(/Online · \d+ ms/)).toBeVisible();
  });

  test('finds a Chinese album by pinyin in the library', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Library' }).click();
    await page
      .getByPlaceholder('Search your library')
      .fill('zhoujielun');
    await expect(
      page.getByRole('button', { name: /周杰伦精选 by/ }).first(),
    ).toBeVisible();
  });

  test('scans all albums for pinyin from the dedicated search screen', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Search' }).click();
    await page.getByPlaceholder('Search your library').fill('zhoujielun');
    await expect(page.getByText('No matches')).toBeVisible();
    await page.getByRole('button', { name: 'Search all albums by pinyin' }).click();
    await expect(page.getByText('Albums (local pinyin scan)')).toBeVisible();
    await expect(
      page.getByRole('button', { name: /周杰伦精选 by/ }).first(),
    ).toBeVisible();
  });

  test('selects a lower-quality download and shows free space', async ({ page }) => {
    await login(page);
    await openSettings(page, 'Downloads and storage');
    await page.getByTestId('download-quality').click();
    await page.getByRole('button', { name: 'Opus 128', exact: true }).click();
    await page.getByTestId('manage-downloads').click();
    await expect(page.getByText('New downloads: Opus 128 kbps')).toBeVisible();
    await expect(page.getByText('Used', { exact: true })).toBeVisible();
    await expect(page.getByText('Free', { exact: true })).toBeVisible();
    await expect(page.getByText('10.00 GB', { exact: true })).toBeVisible();
  });

  test('shows Segue devices when the hub is present', async ({ page }) => {
    await login(page);
    await page.goto('/devices');
    await expect(page.getByText('Connected as laila')).toBeVisible();
    await expect(page.getByText('Living room TV', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play on' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Previous track on Living room TV' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play Living room TV' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Next track on Living room TV' }),
    ).toBeVisible();
    const volume = page.getByRole('slider', { name: 'Volume for Living room TV' });
    await expect(volume).toBeVisible();
    await page.getByRole('button', { name: 'Play Living room TV' }).click();
    await expect(
      page.getByRole('button', { name: 'Pause Living room TV' }),
    ).toBeVisible();
    await volume.focus();
    await page.keyboard.press('ArrowRight');
    await expect(volume).toHaveAttribute('aria-valuenow', '75');
    await expect(page.getByTestId('seek-preview')).toHaveText('75');
    // SSDP is Android-only; the web build explains the limitation.
    await expect(page.getByText(/Speaker discovery runs in the Android app/)).toBeVisible();
  });

  test('shuffles the library while excluding exclusive playlists', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Shuffle' }).first().click();
    await expect(page.getByRole('button', { name: /Now playing:/ })).toBeVisible();
    await page.getByRole('button', { name: /Open queue/ }).first().click();
    await expect(page.getByText('4 tracks · drag to reorder')).toBeVisible();
  });

  test('album Shuffle removes songs from exclusive playlists', async ({ page }) => {
    await login(page);
    await page.goto('/album/al-3');
    await expect(page.getByText('Album', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Shuffle', exact: true }).click();
    await expect(page.getByRole('button', { name: /Now playing:/ })).toBeVisible();
    await page.getByRole('button', { name: /Open queue/ }).first().click();
    await expect(page.getByText('3 tracks · drag to reorder')).toBeVisible();
  });

  test('Firefox progress bar seeks with mouse and keyboard @firefox', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await expect(page.getByRole('button', { name: /Now playing: First Light/ })).toBeVisible();
    // The mock stream is only eight seconds long. Pause from the mini player
    // immediately so the track cannot end during the player morph or the three
    // seek gestures, which would reset the slider.
    const miniPause = page.getByRole('button', { name: 'Pause', exact: true }).first();
    await expect(miniPause).toBeVisible();
    await miniPause.click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.waitForTimeout(900);
    const slider = page
      .getByTestId('player-sheet')
      .getByRole('slider', { name: 'Playback position' });
    const box = await slider.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width * 0.2, box!.y + box!.height / 2);
    await expect
      .poll(async () => Number(await slider.getAttribute('aria-valuenow')))
      .toBeGreaterThan(1);
    const before = Number(await slider.getAttribute('aria-valuenow'));
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(async () => Number(await slider.getAttribute('aria-valuenow')))
      .toBeGreaterThan(before);

    await page.mouse.click(box!.x + box!.width * 0.1, box!.y + box!.height / 2);
    // The range input updates the store on the next render. Read the value only
    // after the 10% jump has landed, otherwise beforeDrag is the previous 8 s.
    await expect
      .poll(async () => Number(await slider.getAttribute('aria-valuenow')))
      .toBeLessThan(2);
    const beforeDrag = Number(await slider.getAttribute('aria-valuenow'));
    await page.mouse.move(box!.x + box!.width * 0.2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.85, box!.y + box!.height / 2, {
      steps: 8,
    });
    await page.mouse.up();
    await expect
      .poll(async () => Number(await slider.getAttribute('aria-valuenow')))
      .toBeGreaterThan(beforeDrag + 5);
  });

  test('restores the queue without starting playback after a reload @smoke', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await expect(
      page.getByRole('button', { name: /Now playing: First Light/ }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('button', { name: /Now playing: First Light/ }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toHaveCount(0);
  });

  test('continues a Segue playback from the handoff pill', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'laila.settings',
        JSON.stringify({ state: { chromeRadius: 'soft' }, version: 0 }),
      );
    });
    await login(page);
    const pill = page.getByRole('button', {
      name: /Continue playback from Living room TV/,
    });
    await expect(pill).toBeVisible();
    const surface = pill.locator('> *').first();
    await expect
      .poll(() => surface.evaluate((node) => getComputedStyle(node).borderRadius))
      .toBe('16px');
    await pill.click();
    await expect(pill).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /Now playing: First Light/ }),
    ).toBeVisible();
  });

  test('dismisses the handoff pill on a tap elsewhere', async ({ page }) => {
    await login(page);
    const pill = page.getByRole('button', {
      name: /Continue playback from Living room TV/,
    });
    await expect(pill).toBeVisible();
    await page.getByRole('heading', { name: /Good |Late night/ }).first().click();
    await expect(pill).toHaveCount(0);
  });

  test('keeps the player open under Devices and returns on back', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    const sheet = page.getByTestId('player-sheet');
    await expect(sheet).toHaveAttribute('aria-modal', 'true');

    await sheet.getByRole('button', { name: 'Devices', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Close devices' })).toBeVisible();
    await page.getByRole('button', { name: 'Close devices' }).click();
    await expect(sheet).toHaveAttribute('aria-modal', 'true');
    await expect(page.getByRole('button', { name: /Now playing: First Light/ })).toHaveCount(0);

    // Escape on the Devices route pops the route, not the player underneath.
    await sheet.getByRole('button', { name: 'Devices', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Close devices' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Close devices' })).toHaveCount(0);
    await expect(sheet).toHaveAttribute('aria-modal', 'true');
  });

  test('continues the last Segue playback and keeps covers after unshuffling', async ({
    page,
  }) => {
    await login(page);
    await openSettings(page, 'Account');
    await page.getByRole('button', { name: 'Devices and Segue' }).click();
    await expect(page.getByText('Last playback')).toBeVisible();
    await page.getByRole('button', { name: 'Continue here' }).click();
    // Close back to Settings (the route has history now) instead of reloading;
    // a reload can race the hub's transfer response and drop the queue.
    await page.getByRole('button', { name: 'Close devices' }).click();
    await expect(
      page.getByRole('button', { name: /Now playing: First Light/ }),
    ).toBeVisible();
    // The hub strips cover ids from relayed queues; the receiver resolves them
    // from getSong, so the grey placeholder becomes the real cover.
    await expect(page.getByTestId('artwork-cover-1').first()).toBeVisible();

    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.getByRole('button', { name: 'Shuffle' }).last().click();
    // Regression: unshuffling restored the un-hydrated original queue, so every
    // cover in the player and queue became a placeholder.
    await expect(page.getByTestId('artwork-cover-1').first()).toBeVisible();
    await expect(page.getByTestId('artwork-placeholder')).toHaveCount(0);
  });

  test('does not nest buttons in the mini player, track rows or queue', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await expect(page.locator('button button')).toHaveCount(0);
    await page.getByRole('button', { name: /Open queue/ }).first().click();
    await expect(page.locator('button button')).toHaveCount(0);
  });

  test('player exposes favourite and more options', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await expect(page.getByRole('button', { name: 'Add to favourites' })).toBeVisible();
    await expect(
      page.getByTestId('player-sheet').getByRole('slider', { name: 'Playback position' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Lyrics', exact: true })).toHaveCount(0);
    await page
      .getByTestId('player-sheet')
      .getByRole('button', { name: 'More options', exact: true })
      .click();
    await expect(page.getByRole('button', { name: 'Add to next' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add to queue' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add to playlist' })).toBeVisible();
  });

  test('advances the player timer monotonically', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.waitForTimeout(900);

    const timer = page.getByTestId('elapsed-time');
    await expect(timer).toBeVisible();
    const seconds = (text: string | null) => {
      const [minutes, rest] = (text ?? '0:00').split(':');
      return Number(minutes) * 60 + Number(rest);
    };

    let value = seconds(await timer.textContent());
    for (let attempt = 0; attempt < 12 && value < 2; attempt += 1) {
      await page.waitForTimeout(250);
      const next = seconds(await timer.textContent());
      expect(next).toBeGreaterThanOrEqual(value);
      value = next;
    }
    expect(value).toBeGreaterThanOrEqual(2);
  });

  test('scrubs the player progress horizontally', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    // Wait for the morph to settle: before that the player is not interactive.
    await page.waitForTimeout(900);
    const slider = page
      .getByTestId('player-sheet')
      .getByRole('slider', { name: 'Playback position' });
    await expect(slider).toBeVisible();
    const box = await slider.boundingBox();
    if (!box) throw new Error('progress bar has no layout box');
    const y = box.y + box.height / 2;

    // Press at 20%, wobble vertically, then drag to 70%. Only X should matter.
    await page.mouse.move(box.x + box.width * 0.2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.45, y + 8, { steps: 6 });

    const preview = page.getByTestId('seek-preview');
    await expect(preview).toBeVisible();
    // The mock stream is an 8 second wav; 45% rounds to 0:04.
    await expect(preview).toHaveText('0:04');

    await page.mouse.move(box.x + box.width * 0.7, y, { steps: 6 });
    await expect(preview).toHaveText('0:06');

    await page.mouse.up();
    await expect(slider).toHaveAttribute('aria-valuenow', '6');
    // The preview clears itself a moment after release.
    await expect(preview).toHaveCount(0);
  });

  test('cross-fades the player backdrop when the cover changes @slow', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Shuffle' }).first().click();
    await page.getByRole('button', { name: /Now playing:/ }).click();
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      const w = window as unknown as { __backdrop: number[][] };
      w.__backdrop = [];
      const start = performance.now();
      const tick = () => {
        const layers = Array.from(
          document.querySelectorAll('[data-testid="player-backdrop"]'),
        ).map((el) => Number(getComputedStyle(el).opacity));
        if (layers.length) w.__backdrop.push(layers);
        if (performance.now() - start < 2400) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.getByTestId('player-sheet').getByRole('button', { name: 'Next track' }).click();
    await page.waitForTimeout(2600);
    const samples = await page.evaluate(
      () => (window as unknown as { __backdrop: number[][] }).__backdrop,
    );
    // Both scenes are visible during the fade, with the incoming one mid-way.
    expect(
      samples.some(
        (layers) => layers.length === 2 && (layers[1] ?? 1) > 0.05 && (layers[1] ?? 1) < 0.95,
      ),
    ).toBe(true);
    // The outgoing layer is dropped after the fade. Poll instead of trusting
    // the last rAF sample: under load the fade can finish a little later.
    await expect
      .poll(
        async () => page.locator('[data-testid="player-backdrop"]').count(),
        { timeout: 5_000 },
      )
      .toBe(1);
  });

  test('toggles exclude-from-shuffle by editing the playlist comment', async ({ page }) => {
    await login(page);
    await page.goto('/playlist/pl-1');
    const exclude = page.getByRole('button', { name: 'Exclude playlist from shuffle' });
    await expect(exclude).toBeVisible();

    const added = page.waitForRequest((request) => {
      if (!request.url().includes('updatePlaylist')) return false;
      return new URL(request.url()).searchParams.get('comment') === '#laila-exclusive';
    });
    await exclude.click();
    await added;
    await expect(
      page.getByRole('button', { name: 'Include playlist in shuffle' }),
    ).toBeVisible();
    await expect(page.getByTestId('exclusive-slash')).toBeVisible();
    await expect(page.getByText('#laila-exclusive')).toHaveCount(0);

    const removed = page.waitForRequest((request) => {
      if (!request.url().includes('updatePlaylist')) return false;
      return new URL(request.url()).searchParams.get('comment') === '';
    });
    await page.getByRole('button', { name: 'Include playlist in shuffle' }).click();
    await removed;
    await expect(
      page.getByRole('button', { name: 'Exclude playlist from shuffle' }),
    ).toBeVisible();
    await expect(page.getByTestId('exclusive-slash')).toHaveCount(0);
  });

  test('opens favourites from the playlists section', async ({ page }) => {
    await login(page);
    await expect(page.getByRole('button', { name: 'Open favourites' })).toBeVisible();
    await page.goto('/library');
    await page.getByRole('button', { name: 'Playlists' }).click();
    await page.getByRole('button', { name: 'Open favourites' }).click();
    await expect(page.getByText('Starred tracks and albums.')).toBeVisible();
    await expect(page.getByText('Songs', { exact: true })).toBeVisible();
    await expect(page.getByText('First Light').first()).toBeVisible();
    await page.getByRole('button', { name: 'Pin favourites' }).click();
    await expect(page.getByRole('button', { name: 'Unpin favourites' })).toBeVisible();
    await page.goto('/');
    await expect(page.getByText('Pinned', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open favourites' })).toHaveCount(2);
  });

  test('swiping the cover changes track', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.waitForTimeout(800);
    const cover = page.getByRole('button', { name: /Album cover/ }).first();
    const box = await cover.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    // The queue panel is no longer pre-mounted, so assert the actual track
    // change rather than any "Slow Motion" text inside the player sheet.
    await expect(page.locator('[aria-label^="Now playing: Slow Motion"]')).toHaveCount(1);
    // The new cover must slide back in, not stay parked off-screen.
    await page.waitForTimeout(700);
    const after = await page.getByRole('button', { name: /Album cover/ }).first().boundingBox();
    expect(after).not.toBeNull();
    if (!after) return;
    expect(Math.abs(after.x - box.x)).toBeLessThan(4);
  });

  test('pins and unpins an album from Home', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'More album options' }).click();
    await page.getByRole('button', { name: 'Pin album' }).click();
    await page.goto('/');
    await expect(page.getByText('Pinned', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'More album options' }).click();
    await page.getByRole('button', { name: 'Unpin album' }).click();
    await page.goto('/');
    await expect(page.getByText('Pinned', { exact: true })).toHaveCount(0);
  });

  test('opens album actions', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'More album options' }).click();
    await expect(page.getByRole('button', { name: 'Add album to queue' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add album to playlist' })).toBeVisible();
  });

  test('marks playlists that already contain the track', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'More options for First Light' }).click();
    await page.getByRole('button', { name: 'Add to playlist' }).click();
    await expect(page.getByText('Excluded from shuffle').first()).toBeVisible();
    const evening = page.getByRole('checkbox', { name: 'Evening' });
    await expect(evening).toBeChecked();
    await expect(page.getByText('Already in playlist').first()).toBeVisible();
    await evening.click();
    await expect(evening).not.toBeChecked();
    await expect(page.getByText('Will be removed').first()).toBeVisible();
    const remove = page.waitForRequest((request) => {
      if (!request.url().includes('updatePlaylist')) return false;
      return new URL(request.url()).searchParams.has('songIndexToRemove');
    });
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await remove;
  });

  test('adds an album track to a playlist', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /Blue Hour by/ }).first().click();
    await page.getByRole('button', { name: 'More options for First Light' }).click();
    await page.getByRole('button', { name: 'Add to playlist' }).click();
    await expect(page.getByRole('checkbox', { name: 'Evening' })).toBeVisible();
    await page.getByRole('checkbox', { name: 'Evening' }).click();
    const update = page.waitForRequest((request) => request.url().includes('updatePlaylist'));
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await update;
    await expect(page.getByRole('checkbox', { name: 'Evening' })).toHaveCount(0);
  });

  test('creates, fills and deletes a playlist', async ({ page }) => {
    await login(page);
    await page.goto('/library');
    await page.getByRole('button', { name: 'Playlists' }).click();
    await page.getByRole('button', { name: 'New playlist', exact: true }).click();
    await page.getByPlaceholder('Road trip').fill('Road test');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Road test' })).toBeVisible();

    await page.getByRole('button', { name: 'Add tracks' }).click();
    await page.getByPlaceholder('Search songs').fill('First Light');
    const add = page.getByRole('checkbox', {
      name: 'Add First Light from A Quiet Place to the playlist',
    });
    await expect(add).toBeVisible();
    await add.click();
    const update = page.waitForRequest((request) =>
      request.url().includes('updatePlaylist'),
    );
    await page.getByRole('button', { name: 'Add 1 track', exact: true }).click();
    await update;
    await expect(page.getByText('First Light').first()).toBeVisible();

    await page.getByRole('button', { name: 'Select', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Select First Light' }).click();
    const removed = page.waitForRequest((request) => {
      if (!request.url().includes('updatePlaylist')) return false;
      return new URL(request.url()).searchParams.has('songIndexToRemove');
    });
    await page
      .getByRole('button', { name: 'Remove selected tracks from the playlist' })
      .click();
    await removed;
    await expect(page.getByText('Empty playlist')).toBeVisible();

    await page.getByRole('button', { name: 'More playlist options' }).click();
    await page.getByRole('button', { name: 'Rename playlist' }).click();
    const nameField = page.getByPlaceholder('Road trip');
    await nameField.fill('Road test 2');
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Road test 2' })).toBeVisible();

    await page.getByRole('button', { name: 'More playlist options' }).click();
    await page.getByRole('button', { name: 'Delete playlist' }).click();
    await expect(page.getByText('Delete playlist?')).toBeVisible();
    await page.getByRole('button', { name: 'Delete playlist' }).last().click();
    await expect(page).toHaveURL(/\/library$/);
    await expect(page.getByRole('button', { name: 'Open playlist Road test 2' })).toHaveCount(0);
  });

  test('read-only playlists hide management actions', async ({ page }) => {
    await login(page);
    await page.goto('/library');
    await page.getByRole('button', { name: 'Playlists' }).click();
    await page.getByRole('button', { name: 'Open playlist Synced' }).click();
    await expect(page.getByRole('heading', { name: 'Synced' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add tracks' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'More playlist options' })).toHaveCount(0);
  });

  test('uploads a server-side playlist cover', async ({ page }) => {
    await loginWithPassword(page);
    await page.getByRole('button', { name: 'Library' }).click();
    await page.getByRole('button', { name: 'Playlists' }).click();
    await page.getByRole('button', { name: 'Open playlist Evening' }).click();
    await expect(page.getByTestId('artwork-cover-0').first()).toBeVisible();

    // The JWT is kept in memory only on the web.
    const storedAuth = await page.evaluate(() =>
      window.localStorage.getItem('laila.auth'),
    );
    expect(storedAuth).not.toContain('mock.jwt');
    expect(storedAuth).not.toContain('"password"');

    const chooser = page.waitForEvent('filechooser');
    const uploadRequest = page.waitForRequest(
      (request) =>
        request.url().includes('/api/playlist/pl-1/image') &&
        request.method() === 'POST',
    );
    await page.getByRole('button', { name: 'More playlist options' }).click();
    await page.getByRole('button', { name: 'Change playlist cover' }).click();
    const file = await chooser;
    await file.setFiles({
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n1cAAAAASUVORK5CYII=',
        'base64',
      ),
    });

    const request = await uploadRequest;
    expect(request.url()).not.toContain('mock.jwt');
    expect(request.headers()['x-nd-authorization']).toMatch(/^Bearer mock\.jwt\./);
    await expect(page.getByTestId('artwork-pl-pl-1_1').first()).toBeVisible();

    await page.getByRole('button', { name: 'More playlist options' }).click();
    await expect(page.getByRole('button', { name: 'Change playlist cover' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove custom cover' })).toHaveCount(0);
  });

  test('asks for the password once after a reload loses the JWT', async ({ page }) => {
    await loginWithPassword(page, { remember: true });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Home' })).toBeVisible();

    const storedAuth = await page.evaluate(() =>
      window.localStorage.getItem('laila.auth'),
    );
    expect(storedAuth).not.toContain('mock.jwt');
    expect(storedAuth).not.toContain('"password"');

    await page.goto('/playlist/pl-1');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'More playlist options' }).click();
    await page.getByRole('button', { name: 'Change playlist cover' }).click();
    const file = await chooser;
    await file.setFiles({
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n1cAAAAASUVORK5CYII=',
        'base64',
      ),
    });

    await expect(page.getByText('Server password', { exact: true })).toBeVisible();
    const loginRequest = page.waitForRequest(
      (request) => request.url().endsWith('/auth/login') && request.method() === 'POST',
    );
    await page.getByPlaceholder('your password').fill('laila');
    await page.getByRole('button', { name: 'Continue' }).click();
    await loginRequest;
    await expect(page.getByTestId('artwork-pl-pl-1_1').first()).toBeVisible();
    await expect(page.getByText('Server password', { exact: true })).toHaveCount(0);
  });

  test('creates a playlist from the add-to-playlist sheet', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /Blue Hour by/ }).first().click();
    await page.getByRole('button', { name: 'More options for First Light' }).click();
    await page.getByRole('button', { name: 'Add to playlist' }).click();
    await page.getByRole('button', { name: 'New playlist', exact: true }).click();
    await page.getByPlaceholder('New playlist name').fill('Instant mix');
    const created = page.waitForRequest((request) =>
      request.url().includes('createPlaylist'),
    );
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    const request = await created;
    expect(new URL(request.url()).searchParams.get('name')).toBe('Instant mix');
    expect(new URL(request.url()).searchParams.getAll('songId').length).toBe(1);
  });

  test('selects two album tracks and adds them to the queue', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /Blue Hour by/ }).first().click();
    await page.getByRole('button', { name: 'Select', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Select First Light' }).click();
    await page.getByRole('checkbox', { name: 'Select Paper Planes' }).click();
    await expect(page.getByText('2 selected')).toBeVisible();
    await page.getByRole('button', { name: 'Add selected tracks to the queue' }).click();
    await expect
      .poll(async () => (await queueState(page)).queue)
      .toEqual(['First Light', 'Paper Planes']);
  });

  test('restores search, library and playlist state after navigating back', async ({
    page,
  }) => {
    await login(page);
    await page.goto('/search');
    const input = page.getByPlaceholder('Search your library');
    await input.fill('Quiet');
    await expect(page.getByRole('button', { name: /A Quiet Place by/ }).first()).toBeVisible();
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await expect(page.getByRole('heading', { name: 'A Quiet Place' })).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByPlaceholder('Search your library')).toHaveValue('Quiet');
    await expect(page.getByRole('button', { name: /A Quiet Place by/ }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(page.getByText('Recent searches')).toBeVisible();
    await page.getByRole('button', { name: 'Quiet', exact: true }).click();
    await expect(page.getByPlaceholder('Search your library')).toHaveValue('Quiet');

    await page.reload();
    await expect(page.getByPlaceholder('Search your library')).toHaveValue('');
    await expect(page.getByText('Recent searches')).toHaveCount(0);

    await page.goto('/library');
    await page.getByRole('button', { name: 'Playlists' }).click();
    await page.getByRole('button', { name: 'Open playlist Evening' }).click();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByRole('button', { name: 'Playlists' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const search = page.getByPlaceholder('Search your library');
    await search.fill('Evening');
    await expect(page.getByRole('button', { name: 'Open playlist Evening' })).toBeVisible();
    await page.getByRole('button', { name: 'Open playlist Evening' }).click();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(
      page.getByPlaceholder('Search your library'),
    ).toHaveValue('Evening');

    await page.goto('/');
    await page.getByRole('button', { name: 'Open playlist Evening' }).click();
    await page.getByPlaceholder('Search in this playlist').fill('Slow');
    await expect(page.getByText('First Light')).toHaveCount(0);
    await page.getByRole('button', { name: 'More options for Slow Motion' }).click();
    await page.getByRole('button', { name: 'Open album' }).click();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByPlaceholder('Search in this playlist')).toHaveValue('Slow');
    await expect(page.getByText('First Light')).toHaveCount(0);
  });

  test('swipes an album track to play next and to the queue @both', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /Blue Hour by/ }).first().click();
    await expect(page.getByRole('heading', { name: 'Blue Hour' })).toBeVisible();

    const swipe = async (title: string, direction: 'left' | 'right') => {
      const row = page.getByRole('button', { name: `Play ${title}` });
      await expect(row).toBeVisible();
      const box = await row.boundingBox();
      expect(box).not.toBeNull();
      const y = box!.y + box!.height / 2;
      const fromX = direction === 'right' ? box!.x + box!.width * 0.2 : box!.x + box!.width * 0.8;
      const toX = direction === 'right' ? box!.x + box!.width * 0.85 : box!.x + box!.width * 0.15;
      await page.mouse.move(fromX, y);
      await page.mouse.down();
      await page.mouse.move(toX, y, { steps: 10 });
      await page.mouse.up();
    };

    // Defaults: swipe right adds to next, swipe left adds to the queue. With
    // nothing playing, "add to next" lands in Up next and the queue stays empty.
    await swipe('Slow Motion', 'right');
    await expect.poll(async () => (await queueState(page)).upNext).toEqual(['Slow Motion']);
    await expect.poll(async () => (await queueState(page)).queue.length).toBe(0);

    // Use a row above the toast: the last row can sit under the toast while it
    // is still visible, which swallows the second pointer sequence under load.
    await swipe('Paper Planes', 'left');
    // Exactly one track: a drag that also registered as a tap would replace the
    // queue with the whole album.
    await expect.poll(async () => (await queueState(page)).queue).toEqual(['Paper Planes']);
  });

  test('long-presses an album track to enter selection @both', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /Blue Hour by/ }).first().click();
    const row = page.getByRole('button', { name: 'Play Paper Planes' });
    await expect(row).toBeVisible();
    const box = await row.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(400);
    await page.mouse.up();

    await expect(page.getByText('1 selected')).toBeVisible();
    // A long press enters selection; it must not start playback.
    await expect(page.getByRole('button', { name: /Now playing:/ })).toHaveCount(0);

    await page.getByRole('button', { name: 'Exit selection' }).click();
    // The per-track menu now lives on the ••• button.
    await page.getByRole('button', { name: 'More options for Paper Planes' }).click();
    await expect(page.getByRole('button', { name: 'Add to next' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add to playlist' })).toBeVisible();
    await page.getByRole('button', { name: 'Add to queue' }).click();
    await expect.poll(async () => (await queueState(page)).queue).toEqual(['Paper Planes']);
    await expect(page.getByRole('button', { name: 'Add to queue' })).toHaveCount(0);
  });

  test('filters the tracks inside a playlist', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Open playlist Evening' }).click();
    // Regression: the search input used to be a sibling of the header text
    // inside the row, squeezing the title into a one-character column.
    const title = page.getByRole('heading', { name: 'Evening' });
    await expect(title).toBeVisible();
    await expect
      .poll(async () => (await title.boundingBox())?.width ?? 0)
      .toBeGreaterThan(40);
    const titleBox = await title.boundingBox();
    expect(titleBox).not.toBeNull();
    expect(titleBox!.height).toBeLessThan(80);
    await page.getByPlaceholder('Search in this playlist').fill('Slow');
    await expect(page.getByText('Slow Motion')).toBeVisible();
    await expect(page.getByText('First Light')).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear playlist search' }).click();
    await expect(page.getByText('First Light')).toBeVisible();
  });

  test('opens the lyrics screen for the current track', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.getByRole('button', { name: /Album cover: tap for lyrics/ }).click();
    await expect(page.getByText('Synced lyrics')).toBeVisible();
    await expect(page.getByText('Lyric line 1')).toBeVisible();
  });

  test('centres the active lyric line on the lyrics screen @both', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.waitForTimeout(900);
    await page.getByRole('button', { name: /Album cover: tap for lyrics/ }).click();
    await expect(page.getByText('Synced lyrics')).toBeVisible();
    await page.keyboard.press(' ');
    await page.getByRole('button', { name: 'Seek to Lyric line 5' }).click();

    const alignment = await page.evaluate(() => {
      const button = document.querySelector('[aria-label="Seek to Lyric line 5"]');
      if (!button) return null;
      const text = [...button.querySelectorAll('*')].find(
        (element) => element.textContent === 'Lyric line 5',
      );
      return text ? getComputedStyle(text).textAlign : null;
    });
    expect(alignment).toBe('center');

    await expect
      .poll(async () => {
        const delta = await page.evaluate(() => {
          const line = document.querySelector('[aria-label="Seek to Lyric line 5"]');
          if (!line) return null;
          let scroller = line.parentElement;
          while (scroller) {
            const style = getComputedStyle(scroller);
            if (
              scroller.scrollHeight > scroller.clientHeight + 10 &&
              /auto|scroll/.test(style.overflowY)
            ) {
              break;
            }
            scroller = scroller.parentElement;
          }
          if (!scroller) return null;
          const lineRect = line.getBoundingClientRect();
          return Math.round(lineRect.top + lineRect.height / 2 - window.innerHeight / 2);
        });
        return delta === null ? 999 : Math.abs(delta);
      })
      .toBeLessThan(12);
  });

  test('centres the lyrics cover and transport in their column', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 900, 'wide layout only');
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.getByRole('button', { name: /Album cover: tap for lyrics/ }).click();
    await expect(page.getByText('Synced lyrics')).toBeVisible();

    const box = async (testId: string) => {
      const rect = await page.getByTestId(testId).boundingBox();
      expect(rect).not.toBeNull();
      return rect!;
    };
    const centre = (rect: { x: number; width: number }) => rect.x + rect.width / 2;
    const coverColumn = await box('lyrics-cover-column');
    const lyricsColumn = await box('lyrics-column');
    const art = await box('lyrics-artwork');
    const title = await box('lyrics-title');
    const transport = await box('lyrics-transport');
    const progress = await box('lyrics-progress');

    // The whole cover stack sits on the column's centre line, not its edge.
    expect(Math.abs(centre(art) - centre(coverColumn))).toBeLessThan(2);
    expect(Math.abs(centre(title) - centre(coverColumn))).toBeLessThan(2);
    expect(Math.abs(centre(transport) - centre(coverColumn))).toBeLessThan(2);
    expect(Math.abs(centre(progress) - centre(coverColumn))).toBeLessThan(2);

    // The cover column keeps the original 38% width capped at 360.
    const viewport = page.viewportSize()!;
    const content = viewport.width - 48;
    expect(Math.abs(coverColumn.width - Math.min(content * 0.38, 360))).toBeLessThan(2);

    const lyricLine = await page.getByRole('button', { name: 'Seek to Lyric line 1' }).boundingBox();
    expect(lyricLine).not.toBeNull();
    if (!lyricLine) return;
    expect(Math.abs(centre(lyricLine) - centre(lyricsColumn))).toBeLessThan(4);
  });

  test('swipes tracks from the lyrics cover on a wide layout', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 900, 'wide layout only');
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.getByRole('button', { name: /Album cover: tap for lyrics/ }).click();
    await expect(page.getByText('Synced lyrics')).toBeVisible();

    const art = await page.getByTestId('lyrics-artwork').boundingBox();
    expect(art).not.toBeNull();
    if (!art) return;
    const y = art.y + art.height / 2;
    await page.mouse.move(art.x + art.width * 0.8, y);
    await page.mouse.down();
    await page.mouse.move(art.x + art.width * 0.1, y, { steps: 12 });
    await page.mouse.up();

    await expect(page.getByRole('heading', { name: 'Slow Motion' }).first()).toBeVisible();
    await expect(page.getByText('Synced lyrics')).toBeVisible();
  });

  test('closing the player animates instead of snapping shut @slow', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      const w = window as unknown as { __surface: number[] };
      w.__surface = [];
      const el = document.querySelector('[data-testid="player-surface"]');
      const start = performance.now();
      const tick = () => {
        if (el) w.__surface.push(Number(getComputedStyle(el).opacity));
        if (performance.now() - start < 400) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.getByRole('button', { name: 'Close player' }).first().click();
    await page.waitForTimeout(500);
    const samples = await page.evaluate(
      () => (window as unknown as { __surface: number[] }).__surface,
    );
    // Regression: an effect on playerOpen used to reset progress to 0, which
    // cancelled the closing spring. The surface must stay up for a few frames.
    expect(samples.filter((opacity) => opacity > 0.5).length).toBeGreaterThan(3);
  });

  test('queue sheet never sits under the morph cover @mobile', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      const w = window as unknown as { __overlap: number[] };
      w.__overlap = [];
      const overlay = document.querySelector('[data-testid="player-morph-overlay"]');
      const start = performance.now();
      const tick = () => {
        // The queue panel is pre-mounted off-screen after the player settles.
        const sheet = document.querySelector('[data-testid="queue-sheet"]');
        if (overlay && sheet) {
          // The cover is the largest overlay child (web adds 0-size wrappers).
          const art = Array.from(overlay.querySelectorAll('*'))
            .map((node) => node.getBoundingClientRect())
            .reduce((big, rect) => (rect.width * rect.height > big.width * big.height ? rect : big));
          const top = sheet.getBoundingClientRect().top;
          // Record overlay opacity on frames where the sheet covers the cover.
          if (top < art.bottom) w.__overlap.push(Number(getComputedStyle(overlay).opacity));
        }
        if (performance.now() - start < 700) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.getByTestId('player-sheet').getByRole('button', { name: 'Open queue' }).click();
    await page.waitForTimeout(800);
    const overlap = await page.evaluate(
      () => (window as unknown as { __overlap: number[] }).__overlap,
    );
    expect(overlap.length).toBeGreaterThan(0);
    expect(overlap.every((opacity) => opacity === 0)).toBe(true);
  });

  test('opens the queue and removes a track @smoke', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Open queue/ }).first().click();
    await expect(page.getByText('4 tracks · drag to reorder')).toBeVisible();
    await page.getByRole('button', { name: /Remove Slow Motion/ }).click();
    await expect(page.getByText('3 tracks · drag to reorder')).toBeVisible();

    // Remove a second row to guard against stale row indices after the shift.
    await page.getByRole('button', { name: 'Remove Paper Planes' }).click();
    await expect(page.getByText('2 tracks · drag to reorder')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play Paper Planes' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Play Night Drive' })).toBeVisible();
  });

  test('reorders the current queue track with Alt+Arrow', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Open queue/ }).first().click();
    await expect(page.getByText('4 tracks · drag to reorder')).toBeVisible();

    const original = ['First Light', 'Slow Motion', 'Paper Planes', 'Night Drive'];
    await expect.poll(async () => (await queueState(page)).queue).toEqual(original);

    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(async () => (await queueState(page)).queue).toEqual([
      'Slow Motion',
      'First Light',
      'Paper Planes',
      'Night Drive',
    ]);

    await page.keyboard.press('Alt+ArrowUp');
    await expect.poll(async () => (await queueState(page)).queue).toEqual(original);
  });

  test('swipes two queue rows to play next after the first one moves', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Open queue/ }).first().click();
    await expect(page.getByText('4 tracks · drag to reorder')).toBeVisible();

    const swipeRight = async (title: string) => {
      const row = page.getByRole('button', { name: `Play ${title}` });
      await expect(row).toBeVisible();
      const box = await row.boundingBox();
      expect(box).not.toBeNull();
      const y = box!.y + box!.height / 2;
      await page.mouse.move(box!.x + box!.width * 0.2, y);
      await page.mouse.down();
      await page.mouse.move(box!.x + box!.width * 0.85, y, { steps: 10 });
      await page.mouse.up();
    };

    await swipeRight('Slow Motion');
    await expect.poll(async () => (await queueState(page)).upNext).toEqual(['Slow Motion']);
    await expect(page.getByText('3 tracks · drag to reorder')).toBeVisible();

    await swipeRight('Paper Planes');
    await expect
      .poll(async () => (await queueState(page)).upNext)
      .toEqual(['Slow Motion', 'Paper Planes']);
    await expect.poll(async () => (await queueState(page)).queue).toEqual([
      'First Light',
      'Night Drive',
    ]);
  });

  test('moves the current track to Trash via menu and Delete, with Undo', async ({ page }) => {
    await login(page);
    await setTrashPlaylist(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page
      .getByTestId('player-sheet')
      .getByRole('button', { name: 'More options', exact: true })
      .click();
    await page.getByRole('button', { name: 'Move to Trash' }).click();

    await expect(page.getByText(/Moved “First Light” to Trash/)).toBeVisible();
    await expect(page.getByText('Slow Motion').first()).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Restored to queue.')).toHaveCount(0);

    await page.getByTestId('player-sheet').getByRole('button', { name: 'Open queue' }).click();
    await expect(page.getByText('First Light').first()).toBeVisible();

    // Reload Home to test the Delete shortcut from a fresh closed-surface state.
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Home' })).toBeVisible();
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.keyboard.press('Delete');
    await expect(page.getByText(/Moved “First Light” to Trash/)).toBeVisible();
    await expect(page.getByText('Slow Motion').first()).toBeVisible();
  });

  test('swipes a queue row left to Trash and undoes it @both', async ({ page }) => {
    await login(page);
    await setTrashPlaylist(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Open queue/ }).first().click();

    const row = page.getByRole('button', { name: 'Play Slow Motion' });
    await expect(row).toBeVisible();
    const box = await row.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width * 0.75, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.2, box!.y + box!.height / 2, {
      steps: 10,
    });
    await page.mouse.up();

    await expect(page.getByText(/Moved “Slow Motion” to Trash/)).toBeVisible();
    await expect(page.getByText('3 tracks · drag to reorder')).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('4 tracks · drag to reorder')).toBeVisible();

    const restored = page.getByRole('button', { name: 'Play Slow Motion' });
    const restoredBox = await restored.boundingBox();
    expect(restoredBox).not.toBeNull();
    await page.mouse.move(restoredBox!.x + restoredBox!.width * 0.25, restoredBox!.y + restoredBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(restoredBox!.x + restoredBox!.width * 0.8, restoredBox!.y + restoredBox!.height / 2, {
      steps: 10,
    });
    await page.mouse.up();

    await expect(page.getByText('Up next')).toBeVisible();
    await expect(page.getByText('Slow Motion').last()).toBeVisible();
    await expect(page.getByText('3 tracks · drag to reorder')).toBeVisible();
  });

  test('opens the downloads and settings screens @smoke', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Downloads' }).click();
    await expect(page.getByText('No downloads yet')).toBeVisible();
    await openSettings(page);
    await expect(page.getByRole('button', { name: 'Playback', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Playback', exact: true }).click();
    await expect(page.getByTestId('streaming-quality')).toBeVisible();
    await page.getByRole('button', { name: 'Appearance', exact: true }).click();
    const rounded = page.getByRole('button', { name: 'Rounded', exact: true });
    await rounded.click();
    await expect(rounded).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Account', exact: true }).click();
    const services = page.getByTestId('services');
    await expect(services).toBeVisible();
    await expect(services.getByText('Navidrome', { exact: true })).toBeVisible();
    await expect(services.getByText('Segue', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Segue hub URL')).toHaveCount(0);
    await services.getByRole('button', { name: 'Advanced', exact: true }).click();
    await expect(page.getByLabel('Segue hub URL')).toBeVisible();
    await page.getByRole('button', { name: 'Appearance', exact: true }).click();
    const hex = page.getByLabel('Custom accent hex colour');
    await hex.fill('0A84FF');
    await page.getByRole('button', { name: 'Apply colour' }).click();
    await expect(hex).toHaveValue('#0A84FF');
  });

  test('forces dark by default and lets the theme be changed', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await login(page);
    await openSettings(page, 'Appearance');
    const card = page.getByTestId('theme-preference');
    await expect(card).toBeVisible();
    const background = () =>
      card.evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(await background()).toBe('rgb(21, 21, 24)');

    const dark = page.getByRole('button', { name: 'Dark', exact: true });
    const light = page.getByRole('button', { name: 'Light', exact: true });
    await expect(dark).toHaveAttribute('aria-pressed', 'true');
    await light.click();
    await expect(light).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(background).toBe('rgb(255, 255, 255)');
    await dark.click();
    await expect.poll(background).toBe('rgb(21, 21, 24)');
  });

  test('manual offline mode shows downloads only', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Downloads' }).click();
    await page.getByRole('button', { name: 'Offline mode off' }).click();
    await expect(page.getByRole('button', { name: 'Offline mode on' })).toBeVisible();
    await page.goto('/');
    await expect(page.getByText('Offline · downloads only')).toBeVisible();
    await expect(page.getByText('No downloads yet')).toBeVisible();
    await page.goto('/library');
    await expect(page.getByText('No downloaded albums')).toBeVisible();
    await page.goto('/downloads');
    await page.getByRole('button', { name: 'Offline mode on' }).click();
    await page.goto('/');
    await expect(page.getByText('Recently played').first()).toBeVisible();
  });

  test('shows saved server instances', async ({ page }) => {
    await login(page);
    await openSettings(page, 'Account');
    await page.getByRole('button', { name: 'Servers and networks' }).click();
    await expect(page.getByText('Any network')).toBeVisible();
    await expect(page.getByText('Active')).toBeVisible();
  });

  test('asks for the secret again when the server was not remembered', async ({ page }) => {
    await page.goto('/login');
    await page.getByPlaceholder('https://music.example.com').fill(mockServerUrl());
    await page.getByPlaceholder('your username').fill('laila');
    await page.getByPlaceholder('paste your API key').fill('test-key');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Home' })).toBeVisible();

    await page.reload();
    await expect(page.getByText('Unlock server')).toBeVisible();
    expect(page.url()).toContain('reconnect=1');
  });

  test('makes no third-party requests', async ({ page }) => {
    const hosts = new Set<string>();
    const allowed = new Set(['localhost', '127.0.0.1']);
    const record = (rawUrl: string) => {
      const url = new URL(rawUrl);
      if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) return;
      hosts.add(url.hostname);
    };
    page.on('request', (request) => record(request.url()));
    page.on('websocket', (socket) => record(socket.url()));

    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: /Now playing: First Light/ }).click();
    await page.getByRole('button', { name: /Album cover: tap for lyrics/ }).click();
    await expect(page.getByText('Synced lyrics')).toBeVisible();

    for (const host of hosts) expect(allowed.has(host)).toBe(true);
  });

  test('service worker caches only the app shell', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: /A Quiet Place by/ }).first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    const cached = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return [];
      await navigator.serviceWorker.ready;
      const urls: string[] = [];
      for (const key of await caches.keys()) {
        const cache = await caches.open(key);
        for (const request of await cache.keys()) urls.push(new URL(request.url).pathname);
      }
      return urls;
    });
    expect(cached.length).toBeGreaterThan(0);
    for (const path of cached) {
      expect(path).not.toMatch(/\/rest\/|\/connect\/|stream|download/);
    }
  });
});
