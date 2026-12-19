import { defineConfig, devices } from '@playwright/test';
import os from 'node:os';
import { MOCK_BASE_PORT } from './tests/e2e/support';

// Day to day: every functional test on Chromium desktop, viewport/touch tests
// on mobile, and a single Firefox check for the web progress bar. Before a
// release run `FULL_E2E=1 npm run test:e2e` to get the full desktop × mobile
// matrix (Firefox still only runs its tagged test).
const fullMatrix = process.env.FULL_E2E === '1';
// Animation/visual timing checks are opt-in: they are the slowest and the most
// sensitive to CPU load. The default suite keeps functional and layout coverage.
const includeSlow = fullMatrix || process.env.SLOW_E2E === '1';
// One mock server per worker keeps mutable playlist state isolated. Default to
// half the CPU count, capped at 4: enough to saturate the suite without
// starving the browser on a small laptop. Override with E2E_WORKERS.
const cpus = os.cpus().length || 2;
const workers = Math.max(
  1,
  Math.min(4, Number(process.env.E2E_WORKERS) || Math.floor(cpus / 2) || 1),
);
const mockServers = Array.from({ length: workers }, (_, index) => ({
  command: `MOCK_PORT=${MOCK_BASE_PORT + index} node scripts/mock-server.mjs`,
  port: MOCK_BASE_PORT + index,
  reuseExistingServer: true,
  timeout: 20_000,
}));

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4174',
    colorScheme: 'dark',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
      grepInvert: includeSlow ? /@mobile|@firefox/ : /@mobile|@firefox|@slow/,
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'] },
      grep: fullMatrix ? undefined : /@both|@mobile/,
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
      grep: /@firefox/,
    },
  ],
  webServer: [
    ...mockServers,
    {
      command: 'npx serve dist -s -l 4174',
      port: 4174,
      reuseExistingServer: true,
      timeout: 30_000,
    },
  ],
});
