import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerConfig } from '@/core/models';
import {
  clearNavidromeFeatures,
  supportsPlaybackReport,
} from '@/services/navidromeFeatures';

const mocks = vi.hoisted(() => ({
  extensions: vi.fn(async () => ['playbackReport'] as string[]),
}));

vi.mock('@/core/subsonic/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/subsonic/client')>();
  return {
    ...actual,
    getOpenSubsonicExtensions: mocks.extensions,
  };
});

const server: ServerConfig = {
  url: 'https://music.example.com',
  username: 'laila',
  authMode: 'apiKey',
  apiKey: 'key',
  serverType: 'navidrome',
  serverVersion: '0.65.0',
};

beforeEach(() => {
  vi.clearAllMocks();
  clearNavidromeFeatures();
});

describe('Navidrome native features', () => {
  it('skips the probe for non-Navidrome servers', async () => {
    await expect(
      supportsPlaybackReport({ ...server, serverType: 'gonic' }),
    ).resolves.toBe(false);
    expect(mocks.extensions).not.toHaveBeenCalled();
  });

  it('skips the probe for servers older than 0.62', async () => {
    await expect(
      supportsPlaybackReport({ ...server, serverVersion: '0.61.9' }),
    ).resolves.toBe(false);
    expect(mocks.extensions).not.toHaveBeenCalled();
  });

  it('caches the extension probe for the session', async () => {
    await expect(supportsPlaybackReport(server)).resolves.toBe(true);
    await expect(supportsPlaybackReport(server)).resolves.toBe(true);
    expect(mocks.extensions).toHaveBeenCalledTimes(1);
  });

  it('returns false when the extension is missing', async () => {
    mocks.extensions.mockResolvedValueOnce(['apiKeyAuthentication']);
    await expect(supportsPlaybackReport(server)).resolves.toBe(false);
  });

  it('does not cache a failed probe', async () => {
    mocks.extensions.mockRejectedValueOnce(new Error('offline'));
    await expect(supportsPlaybackReport(server)).resolves.toBe(false);
    mocks.extensions.mockResolvedValueOnce(['playbackReport']);
    await expect(supportsPlaybackReport(server)).resolves.toBe(true);
    expect(mocks.extensions).toHaveBeenCalledTimes(2);
  });
});
