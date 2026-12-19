import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerConfig } from '@/core/models';
import { useAuthStore } from '@/stores/auth';

const mocks = vi.hoisted(() => ({
  clearHistoryCache: vi.fn(),
  clearNavidromeFeatures: vi.fn(),
}));

vi.mock('@/services/navidromeHistory', () => ({
  clearHistoryCache: mocks.clearHistoryCache,
}));

vi.mock('@/services/navidromeFeatures', () => ({
  clearNavidromeFeatures: mocks.clearNavidromeFeatures,
}));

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
  useAuthStore.setState({
    server,
    servers: [server],
    fallbackKey: null,
    remember: false,
  });
});

describe('native cache lifecycle', () => {
  it('clears caches on logout', () => {
    useAuthStore.getState().logout();

    expect(mocks.clearHistoryCache).toHaveBeenCalledTimes(1);
    expect(mocks.clearNavidromeFeatures).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().servers).toEqual([]);
  });

  it('clears caches when a server is removed', () => {
    useAuthStore.getState().removeServer(server.url, server.username);

    expect(mocks.clearHistoryCache).toHaveBeenCalledTimes(1);
    expect(mocks.clearNavidromeFeatures).toHaveBeenCalledTimes(1);
  });

  it('clears caches when one of several servers is removed', () => {
    const other = { ...server, username: 'other' };
    useAuthStore.setState({ server, servers: [server, other] });

    useAuthStore.getState().removeServer(other.url, other.username);

    expect(mocks.clearHistoryCache).toHaveBeenCalledTimes(1);
    expect(mocks.clearNavidromeFeatures).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().servers).toEqual([server]);
  });
});
