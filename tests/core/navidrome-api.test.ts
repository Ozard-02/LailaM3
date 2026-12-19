import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ServerConfig } from '@/core/models';
import {
  NavidromeError,
  getScrobbles,
  getSongsByIds,
  jwtExpiresAt,
  keepalive,
  login,
  navidromeUrl,
  uploadPlaylistCover,
} from '@/core/navidrome/api';

const server: ServerConfig = {
  url: 'https://music.example.com/library',
  username: 'laila',
  authMode: 'token',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Navidrome native API', () => {
  it('joins paths without dropping a reverse-proxy base path', () => {
    expect(navidromeUrl(server, '/auth/login')).toBe(
      'https://music.example.com/library/auth/login',
    );
    expect(navidromeUrl({ url: 'music.example.com/' }, 'api/playlist')).toBe(
      'https://music.example.com/api/playlist',
    );
  });

  it('logs in with JSON and keeps the token out of the URL', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ token: 'jwt-login' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(login(server, 'secret')).resolves.toEqual({
      token: 'jwt-login',
      refreshedToken: null,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://music.example.com/library/auth/login');
    expect(url).not.toContain('secret');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe(
      'application/json',
    );
    expect(JSON.parse(String(init.body))).toEqual({
      username: 'laila',
      password: 'secret',
    });
  });

  it('sends the JWT only in X-ND-Authorization and returns the refresh', async () => {
    const fetchMock = vi.fn(async () =>
      new Response('{"status":"ok"}', {
        status: 200,
        headers: { 'X-ND-Authorization': 'jwt-refreshed' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const form = new FormData();
    form.append('image', new Blob(['image']), 'cover.jpg');
    await expect(
      uploadPlaylistCover(server, 'jwt-old', 'pl/1', form),
    ).resolves.toBe('jwt-refreshed');

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://music.example.com/library/api/playlist/pl%2F1/image');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['X-ND-Authorization']).toBe('Bearer jwt-old');
    expect(url).not.toContain('jwt-old');
    expect(headers['Content-Type']).toBeUndefined();
  });

  it('maps API errors to statuses without exposing the response body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('artwork upload is disabled: internal detail', { status: 403 }),
      ),
    );

    const form = new FormData();
    form.append('image', new Blob(['image']), 'cover.jpg');
    await expect(
      uploadPlaylistCover(server, 'jwt', 'pl-1', form),
    ).rejects.toMatchObject({
      name: 'NavidromeError',
      status: 403,
      message:
        'Cover uploads are disabled on this server. An admin can enable EnableArtworkUpload.',
    });
  });

  it('reports a rejected sign-in as a password error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('unauthorized', { status: 401 })),
    );

    await expect(login(server, 'wrong')).rejects.toMatchObject({
      name: 'NavidromeError',
      status: 401,
      message: 'The password was not accepted. Check it and try again.',
    });
  });

  it('reports a network failure as a typed error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );

    await expect(login(server, 'secret')).rejects.toBeInstanceOf(NavidromeError);
  });

  it('falls back to the playlist list when keepalive is missing', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(
        new Response('[]', {
          status: 200,
          headers: { 'X-ND-Authorization': 'Bearer jwt-next' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(keepalive(server, 'jwt')).resolves.toBe('jwt-next');
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    expect(calls[0]?.[0]).toBe('https://music.example.com/library/api/keepalive/ping');
    expect(calls[1]?.[0]).toBe('https://music.example.com/library/api/playlist');
  });

  it('reads exp from a JWT payload and tolerates opaque tokens', () => {
    const payload = Buffer.from(JSON.stringify({ exp: 1_800_000_000 }))
      .toString('base64url');
    expect(jwtExpiresAt(`header.${payload}.signature`)).toBe(1_800_000_000_000);
    expect(jwtExpiresAt('not-a-jwt')).toBeNull();
  });

  it('pages native scrobble history with Unix seconds and a JWT', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify([
            { id: 1, mediaFileId: 'song-1', submissionTime: 1_700_000_000 },
            { id: 2, mediaFileId: 'song-2', submissionTime: 1_700_000_100 },
          ]),
          {
            status: 200,
            headers: {
              'X-Total-Count': '2',
              'X-ND-Authorization': 'jwt-next',
            },
          },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await getScrobbles(server, 'jwt', {
      from: 1_700_000_000_000,
      to: 1_700_000_200_000,
      start: 0,
      end: 500,
    });

    expect(result.scrobbles).toEqual([
      { id: 1, mediaFileId: 'song-1', submissionTime: 1_700_000_000 },
      { id: 2, mediaFileId: 'song-2', submissionTime: 1_700_000_100 },
    ]);
    expect(result.total).toBe(2);
    expect(result.refreshedToken).toBe('jwt-next');

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const parsed = new URL(url);
    expect(parsed.pathname).toBe('/library/api/scrobble');
    expect(parsed.searchParams.get('from')).toBe('1700000000');
    expect(parsed.searchParams.get('to')).toBe('1700000200');
    expect(parsed.searchParams.get('_start')).toBe('0');
    expect(parsed.searchParams.get('_end')).toBe('500');
    expect(parsed.searchParams.get('_sort')).toBe('submission_time');
    expect(parsed.searchParams.get('_order')).toBe('asc');
    expect((init.headers as Record<string, string>)['X-ND-Authorization']).toBe(
      'Bearer jwt',
    );
  });

  it('rejects malformed scrobble rows instead of dropping them silently', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify([{ id: 1, mediaFileId: 'song-1' }]), {
          status: 200,
        }),
      ),
    );

    await expect(
      getScrobbles(server, 'jwt', { start: 0, end: 500 }),
    ).rejects.toMatchObject({
      status: 0,
      message: 'The server returned an unexpected listening history response.',
    });
  });

  it('maps a missing history endpoint to an upgrade message, not a cover error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('not found', { status: 404 })),
    );

    await expect(
      getScrobbles(server, 'jwt', { start: 0, end: 500 }),
    ).rejects.toMatchObject({
      status: 404,
      message: 'This server does not provide listening history. Navidrome 0.64 or newer is required.',
    });
  });

  it('resolves songs in one batched native request', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify([
            {
              id: 'song-1',
              title: 'First Light',
              albumId: 'al-1',
              hasCoverArt: true,
              duration: 120,
            },
          ]),
          {
            status: 200,
            headers: { 'X-ND-Authorization': 'jwt-next' },
          },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await getSongsByIds(server, 'jwt', ['song-1', 'song-2']);

    expect(result.songs).toEqual([
      {
        id: 'song-1',
        title: 'First Light',
        albumId: 'al-1',
        hasCoverArt: true,
        duration: 120,
      },
    ]);
    expect(result.refreshedToken).toBe('jwt-next');

    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    const parsed = new URL(url);
    expect(parsed.pathname).toBe('/library/api/song');
    expect(JSON.parse(parsed.searchParams.get('_filters') ?? '{}')).toEqual({
      id: ['song-1', 'song-2'],
    });
    expect(parsed.searchParams.get('_start')).toBe('0');
    expect(parsed.searchParams.get('_end')).toBe('2');
  });

  it('does not request metadata for an empty id list', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(getSongsByIds(server, 'jwt', [])).resolves.toEqual({
      songs: [],
      refreshedToken: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
