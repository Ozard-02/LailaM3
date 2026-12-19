import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerConfig } from '@/core/models';
import { useAuthStore } from '@/stores/auth';

const mocks = vi.hoisted(() => ({
  ping: vi.fn(),
  ensureSession: vi.fn(),
  signOutAll: vi.fn(),
}));

vi.mock('@/core/subsonic/client', () => ({ ping: mocks.ping }));
vi.mock('@/services/navidromeAuth', () => ({
  ensureSession: mocks.ensureSession,
  signOutAll: mocks.signOutAll,
}));
vi.mock('@/services/navidromeHistory', () => ({ clearHistoryCache: vi.fn() }));
vi.mock('@/services/navidromeFeatures', () => ({ clearNavidromeFeatures: vi.fn() }));

const existing: ServerConfig = {
  url: 'http://other.example',
  username: 'other',
  authMode: 'apiKey',
  apiKey: 'key',
  serverType: 'navidrome',
  serverVersion: '0.65.0',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.ping.mockResolvedValue({ type: 'navidrome', serverVersion: '0.65.0' });
  mocks.ensureSession.mockResolvedValue(undefined);
  useAuthStore.setState({
    server: null,
    servers: [],
    remember: false,
    connecting: false,
    error: null,
    fallbackKey: null,
  });
});

describe('multi-server same-account connect', () => {
  it('adds several servers with separate per-server tokens and activates the first', async () => {
    const results = await useAuthStore.getState().connectMany(
      {
        urls: ['http://a.example', 'http://b.example'],
        username: 'same',
        password: 'pw',
      },
      { remember: true },
    );

    expect(results.map((item) => item.ok)).toEqual([true, true]);
    const state = useAuthStore.getState();
    expect(state.servers.map((item) => item.url)).toEqual([
      'http://a.example',
      'http://b.example',
    ]);
    expect(state.server?.url).toBe('http://a.example');
    expect(state.remember).toBe(true);
    expect(state.servers.every((item) => item.username === 'same')).toBe(true);
    expect(state.servers.every((item) => Boolean(item.salt && item.token))).toBe(true);
    expect(state.servers[0]!.salt).not.toBe(state.servers[1]!.salt);
    expect(state.servers[0]!.token).not.toBe(state.servers[1]!.token);
    expect(mocks.ping).toHaveBeenCalledTimes(2);
    expect(mocks.ensureSession).toHaveBeenCalledTimes(2);
  });

  it('keeps successes when one server fails and reports the failure', async () => {
    mocks.ping.mockImplementation(async (server: ServerConfig) => {
      if (server.url.includes('bad')) throw new Error('Wrong username or password');
      return { type: 'navidrome', serverVersion: '0.65.0' };
    });

    const results = await useAuthStore.getState().connectMany(
      {
        urls: ['http://good.example', 'http://bad.example'],
        username: 'same',
        password: 'pw',
      },
      { remember: true },
    );

    expect(results).toMatchObject([
      { url: 'http://good.example', ok: true },
      { url: 'http://bad.example', ok: false, error: 'Wrong username or password' },
    ]);
    const state = useAuthStore.getState();
    expect(state.servers.map((item) => item.url)).toEqual(['http://good.example']);
    expect(state.server?.url).toBe('http://good.example');
  });

  it('preserves other saved servers and the active server when adding', async () => {
    useAuthStore.setState({
      server: existing,
      servers: [existing],
      remember: true,
      fallbackKey: null,
    });

    const results = await useAuthStore.getState().connectMany(
      {
        urls: ['http://a.example'],
        username: 'same',
        password: 'pw',
      },
      { remember: true },
    );

    expect(results[0]?.ok).toBe(true);
    const state = useAuthStore.getState();
    expect(state.servers.map((item) => item.url)).toEqual([
      'http://other.example',
      'http://a.example',
    ]);
    expect(state.server?.url).toBe('http://other.example');
  });

  it('does not persist tokens when remember is off', async () => {
    await useAuthStore.getState().connectMany(
      {
        urls: ['http://a.example'],
        username: 'same',
        password: 'pw',
      },
      { remember: false },
    );

    const added = useAuthStore.getState().servers[0]!;
    expect(added.salt).toBeUndefined();
    expect(added.token).toBeUndefined();
    expect(useAuthStore.getState().remember).toBe(false);
  });

  it('updates an existing url+username instead of duplicating it', async () => {
    const prior: ServerConfig = {
      url: 'http://a.example',
      username: 'same',
      authMode: 'token',
      token: 'old',
      salt: 'old',
    };
    useAuthStore.setState({ server: prior, servers: [prior] });

    await useAuthStore.getState().connectMany(
      {
        urls: ['http://a.example'],
        username: 'same',
        password: 'pw',
      },
      { remember: true },
    );

    const state = useAuthStore.getState();
    expect(state.servers).toHaveLength(1);
    expect(state.servers[0]!.token).not.toBe('old');
    expect(state.servers[0]!.serverType).toBe('navidrome');
  });
});
