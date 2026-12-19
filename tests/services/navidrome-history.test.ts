import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerConfig } from '@/core/models';
import { serverKey } from '@/core/servers/switch';
import {
  HistoryUnsupportedError,
  clearHistoryCache,
  loadHistory,
} from '@/services/navidromeHistory';
import { signOut } from '@/services/navidromeAuth';
import { writeSession } from '@/services/navidromeSession';

const server: ServerConfig = {
  url: 'https://music.example.com',
  username: 'laila',
  authMode: 'apiKey',
  apiKey: 'key',
  serverType: 'navidrome',
  serverVersion: '0.65.0',
};

function json(
  body: unknown,
  headers: Record<string, string> = {},
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

const scrobbles = [
  { id: 1, mediaFileId: 'song-1', submissionTime: 1_700_000_000 },
  { id: 2, mediaFileId: 'song-2', submissionTime: 1_700_000_100 },
  { id: 3, mediaFileId: 'song-3', submissionTime: 1_700_000_200 },
];

function scrobbleRows(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    mediaFileId: 'song-1',
    submissionTime: 1_700_000_000 + index,
  }));
}

function largeHistoryFetch(
  rows: ReturnType<typeof scrobbleRows>,
  total: number,
) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/scrobble') {
      return json(rows, { 'X-Total-Count': String(total) });
    }
    if (url.pathname === '/api/song') {
      return json([
        {
          id: 'song-1',
          title: 'Track',
          artist: 'Artist',
          album: 'Album',
          albumId: 'album-1',
          duration: 120,
        },
      ]);
    }
    return json({}, {}, 404);
  });
}

beforeEach(async () => {
  clearHistoryCache();
  await writeSession(
    serverKey(server),
    { token: 'jwt-test', refreshedAt: Date.now() },
    false,
  );
});

afterEach(async () => {
  clearHistoryCache();
  await signOut(server);
  vi.unstubAllGlobals();
});

describe('Navidrome history loader', () => {
  it('pages the history, rotates the JWT and resolves metadata in one batch', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/scrobble') {
        const start = Number(url.searchParams.get('_start'));
        if (start === 0) {
          return json(scrobbles.slice(0, 2), {
            'X-Total-Count': '3',
            'X-ND-Authorization': 'jwt-page-2',
          });
        }
        return json([scrobbles[2]], {
          'X-Total-Count': '3',
          'X-ND-Authorization': 'jwt-page-3',
        });
      }
      if (url.pathname === '/api/song') {
        const filter = JSON.parse(url.searchParams.get('_filters') ?? '{}') as {
          id: string[];
        };
        const songs = filter.id
          .filter((id) => id !== 'song-3')
          .map((id) => ({
            id,
            title: `Track ${id}`,
            artist: 'Artist',
            album: 'Album',
            albumId: 'album-1',
            duration: 120,
          }));
        return json(songs, { 'X-ND-Authorization': 'jwt-meta' });
      }
      return json({}, {}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    const progress: string[] = [];
    const result = await loadHistory(
      server,
      { from: 1_700_000_000_000, to: 1_700_000_300_000 },
      {
        remember: false,
        onProgress: (item) => progress.push(`${item.phase}:${item.loaded}/${item.total}`),
      },
    );

    expect(result.truncated).toBe(false);
    expect(result.plays).toHaveLength(3);
    expect(result.plays.map((play) => play.trackId)).toEqual([
      'song-1',
      'song-2',
      'song-3',
    ]);
    expect(result.plays[0]?.track.title).toBe('Track song-1');
    expect(result.plays[2]?.metadataMissing).toBe(true);
    expect(progress).toEqual([
      'history:2/3',
      'history:3/3',
      'metadata:3/3',
    ]);

    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    const first = new URL(calls[0]?.[0] as string);
    expect(first.searchParams.get('from')).toBe('1700000000');
    expect(first.searchParams.get('to')).toBe('1700000300');
    expect(first.searchParams.get('_start')).toBe('0');
    expect(first.searchParams.get('_end')).toBe('500');
    expect(first.searchParams.get('_order')).toBe('asc');
    expect((calls[0]?.[1].headers as Record<string, string>)['X-ND-Authorization']).toBe(
      'Bearer jwt-test',
    );

    const second = new URL(calls[1]?.[0] as string);
    expect(second.searchParams.get('_start')).toBe('2');
    expect((calls[1]?.[1].headers as Record<string, string>)['X-ND-Authorization']).toBe(
      'Bearer jwt-page-2',
    );

    const metadata = new URL(calls[2]?.[0] as string);
    expect(metadata.pathname).toBe('/api/song');
    expect((calls[2]?.[1].headers as Record<string, string>)['X-ND-Authorization']).toBe(
      'Bearer jwt-page-3',
    );

    const callsAfterFirstLoad = fetchMock.mock.calls.length;
    await loadHistory(server, { from: 1_700_000_000_000, to: 1_700_000_300_000 }, {
      remember: false,
    });
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirstLoad);
  });

  it('turns a missing history endpoint into an upgrade error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('not found', { status: 404 })),
    );

    await expect(loadHistory(server, {}, { remember: false })).rejects.toBeInstanceOf(
      HistoryUnsupportedError,
    );
  });

  it('keeps unresolved tracks in totals when metadata resolution fails', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/scrobble') {
        return json([scrobbles[0]], { 'X-Total-Count': '1' });
      }
      return new Response('bad filter', { status: 400 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await loadHistory(server, {}, { remember: false });

    expect(result.plays).toHaveLength(1);
    expect(result.plays[0]?.metadataMissing).toBe(true);
    expect(result.plays[0]?.track.title).toBe('Unavailable track');
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/song'))).toBe(
      true,
    );
  });

  it('does not ask for metadata when the period has no scrobbles', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe('/api/scrobble');
      return json([], { 'X-Total-Count': '0' });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await loadHistory(server, {}, { remember: false });
    expect(result).toEqual({ plays: [], truncated: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('caps the period at 20,000 plays and flags truncation', async () => {
    const rows = scrobbleRows(20_001);
    const fetchMock = largeHistoryFetch(rows, rows.length);
    vi.stubGlobal('fetch', fetchMock);

    const result = await loadHistory(server, {}, { remember: false });

    expect(result.plays).toHaveLength(20_000);
    expect(result.truncated).toBe(true);
    const calls = fetchMock.mock.calls as unknown as [string][];
    expect(calls.some(([url]) => url.includes('/api/song'))).toBe(true);
  });

  it('does not flag truncation when the period ends exactly at the cap', async () => {
    const rows = scrobbleRows(20_000);
    const fetchMock = largeHistoryFetch(rows, rows.length);
    vi.stubGlobal('fetch', fetchMock);

    const result = await loadHistory(server, {}, { remember: false });

    expect(result.plays).toHaveLength(20_000);
    expect(result.truncated).toBe(false);
  });
});
