import { expect, test } from './support';

test('serves the CSP and installable head tags', async ({ page }) => {
  await page.goto('/login');

  const csp = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute('content');

  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("style-src 'self' 'unsafe-inline'");
  expect(csp).toContain("connect-src 'self' data: blob: http: https: ws: wss:");
  expect(csp).toContain("worker-src 'self' blob:");
  expect(csp).not.toContain('unsafe-eval');

  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute(
    'content',
    'dark light',
  );
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.json',
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    'href',
    '/icon.png',
  );
  await expect(page.locator('style#laila-base')).toHaveCount(1);
});
