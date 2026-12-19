import { test as base, expect, type Page } from '@playwright/test';

/** One mock server per worker, started by playwright.config.ts. */
export const MOCK_BASE_PORT = 4550;

export function mockServerUrl(parallelIndex?: number): string {
  const index = parallelIndex ?? base.info().parallelIndex;
  return `http://localhost:${MOCK_BASE_PORT + index}`;
}

/**
 * Reset playlist state before every test. Each worker has its own mock server
 * port, so parallel files never share mutable state.
 */
export const test = base.extend<{ resetMockState: void }>({
  resetMockState: [
    // Playwright requires the first fixture argument to be destructured.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, testInfo) => {
      const url = `${mockServerUrl(testInfo.parallelIndex)}/__reset`;
      const response = await fetch(url, { method: 'POST' });
      if (!response.ok) {
        throw new Error(`Mock reset failed at ${url}: HTTP ${response.status}`);
      }
      await use();
    },
    { auto: true },
  ],
});

export { expect };

export async function openSettings(page: Page, section?: string): Promise<void> {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  if (section) {
    await page.getByRole('button', { name: section, exact: true }).click();
  }
}

export async function login(page: Page): Promise<void> {
  const url = mockServerUrl();
  const auth = JSON.stringify({
    state: {
      remember: true,
      fallbackKey: `${url}|laila`,
      server: {
        url,
        username: 'laila',
        authMode: 'apiKey',
        apiKey: 'test-key',
        serverType: 'navidrome',
        serverVersion: '0.65.0',
      },
      servers: [
        {
          url,
          username: 'laila',
          authMode: 'apiKey',
          apiKey: 'test-key',
          serverType: 'navidrome',
          serverVersion: '0.65.0',
        },
      ],
    },
    version: 0,
  });
  // Skip the login form for the common case. The init script survives reloads,
  // which matches the remembered-server behavior the form produces.
  await page.addInitScript((value) => {
    window.localStorage.setItem('laila.auth', value);
  }, auth);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Home' })).toBeVisible();
}

/** Password login through the real form; the mock accepts password "laila". */
export async function loginWithPassword(
  page: Page,
  options: { remember?: boolean; password?: string } = {},
): Promise<void> {
  await page.goto('/login');
  await page.getByPlaceholder('https://music.example.com').fill(mockServerUrl());
  await page.getByPlaceholder('your username').fill('laila');
  await page.getByRole('button', { name: 'Password', exact: true }).click();
  await page.getByPlaceholder('your password').fill(options.password ?? 'laila');
  if (options.remember) {
    await page.getByRole('button', { name: 'Remember this server' }).click();
  }
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Home' })).toBeVisible();
}
