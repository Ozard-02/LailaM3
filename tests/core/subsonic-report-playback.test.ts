import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ServerConfig } from '@/core/models';
import { reportPlayback } from '@/core/subsonic/client';

const server: ServerConfig = {
  url: 'https://music.example.com',
  username: 'laila',
  authMode: 'apiKey',
  apiKey: 'test-key',
};

function ok(): Response {
  return new Response(
    JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1' } }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Subsonic reportPlayback', () => {
  it('sends OpenSubsonic timeline fields and the ignoreScrobble flag', async () => {
    const fetchMock = vi.fn(async () => ok());
    vi.stubGlobal('fetch', fetchMock);

    await reportPlayback(server, {
      mediaId: 'song-1',
      positionMs: 45_678,
      state: 'playing',
      playbackRate: 1,
      ignoreScrobble: true,
    });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const parsed = new URL(url);
    expect(parsed.pathname).toBe('/rest/reportPlayback.view');
    expect(parsed.searchParams.get('apiKey')).toBe('test-key');
    expect(parsed.searchParams.get('mediaId')).toBe('song-1');
    expect(parsed.searchParams.get('mediaType')).toBe('song');
    expect(parsed.searchParams.get('positionMs')).toBe('45678');
    expect(parsed.searchParams.get('state')).toBe('playing');
    expect(parsed.searchParams.get('playbackRate')).toBe('1');
    expect(parsed.searchParams.get('ignoreScrobble')).toBe('true');
    expect(init.method).toBeUndefined();
  });

  it('does not retry a failed state transition', async () => {
    const fetchMock = vi.fn(
      async () => new Response('temporary failure', { status: 503 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      reportPlayback(server, {
        mediaId: 'song-1',
        positionMs: 0,
        state: 'stopped',
      }),
    ).rejects.toMatchObject({ endpoint: 'reportPlayback' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
