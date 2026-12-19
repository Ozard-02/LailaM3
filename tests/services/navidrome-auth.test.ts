import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerConfig } from '@/core/models';
import { NavidromeError, login, keepalive } from '@/core/navidrome/api';
import {
  SESSION_REFRESH_INTERVAL_MS,
  PasswordRequiredError,
  ensureSession,
  keepSessionAlive,
  signOut,
  supportsPlaylistCovers,
  withSession,
} from '@/services/navidromeAuth';
import { readSession, writeSession } from '@/services/navidromeSession';

vi.mock('@/core/navidrome/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/navidrome/api')>();
  return {
    ...actual,
    login: vi.fn(),
    keepalive: vi.fn(),
  };
});

const loginMock = vi.mocked(login);
const keepaliveMock = vi.mocked(keepalive);

const server: ServerConfig = {
  url: 'https://music.example.com',
  username: 'laila',
  authMode: 'apiKey',
  apiKey: 'key',
  serverType: 'navidrome',
};

beforeEach(() => {
  vi.clearAllMocks();
  loginMock.mockResolvedValue({ token: 'jwt-login', refreshedToken: null });
  keepaliveMock.mockResolvedValue('jwt-keepalive');
});

afterEach(async () => {
  await signOut(server);
  vi.restoreAllMocks();
});

describe('Navidrome session handling', () => {
  it('keeps cover actions available while a legacy config has no server type', () => {
    expect(supportsPlaylistCovers({ ...server, serverType: undefined })).toBe(true);
    expect(supportsPlaylistCovers(server)).toBe(true);
    expect(supportsPlaylistCovers({ ...server, serverType: 'gonic' })).toBe(false);
  });

  it('reuses a valid stored JWT without logging in again', async () => {
    await writeSession(
      `${server.url}|${server.username}`,
      { token: 'jwt-stored', refreshedAt: Date.now() },
      false,
    );

    await expect(ensureSession(server, { remember: false })).resolves.toBe('jwt-stored');
    expect(loginMock).not.toHaveBeenCalled();
  });

  it('asks for a password when no token or password is available', async () => {
    await expect(ensureSession(server, { remember: false })).rejects.toBeInstanceOf(
      PasswordRequiredError,
    );
  });

  it('logs in with a one-time password and never stores the password', async () => {
    await expect(
      ensureSession(server, { remember: false, password: 'secret' }),
    ).resolves.toBe('jwt-login');
    expect(loginMock).toHaveBeenCalledWith(server, 'secret');
    await expect(readSession(`${server.url}|${server.username}`)).resolves.toMatchObject({
      token: 'jwt-login',
    });
  });

  it('retries a 401 once with a password and stores the refreshed token', async () => {
    await writeSession(
      `${server.url}|${server.username}`,
      { token: 'jwt-stored', refreshedAt: Date.now() },
      false,
    );
    const action = vi
      .fn()
      .mockRejectedValueOnce(new NavidromeError(401, 'expired'))
      .mockResolvedValueOnce({ result: 'done', refreshedToken: 'jwt-after-upload' });

    await expect(
      withSession(server, { remember: false, password: 'secret' }, action),
    ).resolves.toBe('done');
    expect(action).toHaveBeenCalledTimes(2);
    expect(loginMock).toHaveBeenCalledTimes(1);
    await expect(readSession(`${server.url}|${server.username}`)).resolves.toMatchObject({
      token: 'jwt-after-upload',
    });
  });

  it('does not loop when the retried action still returns 401', async () => {
    await writeSession(
      `${server.url}|${server.username}`,
      { token: 'jwt-stored', refreshedAt: Date.now() },
      false,
    );
    const action = vi.fn().mockRejectedValue(new NavidromeError(401, 'expired'));

    await expect(
      withSession(server, { remember: false, password: 'secret' }, action),
    ).rejects.toMatchObject({ status: 401 });
    expect(action).toHaveBeenCalledTimes(2);
    expect(loginMock).toHaveBeenCalledTimes(1);
  });

  it('does not call keepalive before the refresh interval', async () => {
    await writeSession(
      `${server.url}|${server.username}`,
      { token: 'jwt-stored', refreshedAt: Date.now() },
      false,
    );
    await keepSessionAlive(server, false);
    expect(keepaliveMock).not.toHaveBeenCalled();
  });

  it('refreshes a stale session and persists the new token', async () => {
    const stale = Date.now() - SESSION_REFRESH_INTERVAL_MS - 1;
    await writeSession(
      `${server.url}|${server.username}`,
      { token: 'jwt-stored', refreshedAt: stale },
      false,
    );

    await keepSessionAlive(server, false);
    expect(keepaliveMock).toHaveBeenCalledWith(server, 'jwt-stored');
    await expect(readSession(`${server.url}|${server.username}`)).resolves.toMatchObject({
      token: 'jwt-keepalive',
    });
  });

  it('clears the session when keepalive reports 401', async () => {
    keepaliveMock.mockRejectedValueOnce(new NavidromeError(401, 'expired'));
    const stale = Date.now() - SESSION_REFRESH_INTERVAL_MS - 1;
    await writeSession(
      `${server.url}|${server.username}`,
      { token: 'jwt-stored', refreshedAt: stale },
      false,
    );

    await keepSessionAlive(server, false);
    await expect(readSession(`${server.url}|${server.username}`)).resolves.toBeNull();
  });

  it('skips keepalive on non-Navidrome servers and without a session', async () => {
    await keepSessionAlive({ ...server, serverType: 'gonic' }, false);
    await keepSessionAlive(server, false);
    expect(keepaliveMock).not.toHaveBeenCalled();
  });
});
