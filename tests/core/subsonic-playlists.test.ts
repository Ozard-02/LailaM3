import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPlaylist,
  deletePlaylist,
  updatePlaylist,
} from '@/core/subsonic/client';
import type { ServerConfig } from '@/core/models';

const server: ServerConfig = {
  url: 'http://music.test',
  username: 'laila',
  authMode: 'apiKey',
  apiKey: 'test-key',
};

function captureFetch(body: unknown) {
  const calls: URL[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      calls.push(new URL(String(input)));
      return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok', ...(body as object) } }), {
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('playlist writes', () => {
  it('creates a playlist with the selected songs', async () => {
    const calls = captureFetch({ playlist: { id: 'pl-new', name: 'Road trip' } });
    const created = await createPlaylist(server, {
      name: 'Road trip',
      songIds: ['song-1', 'song-2'],
    });

    expect(created?.id).toBe('pl-new');
    expect(calls[0]?.pathname).toBe('/rest/createPlaylist.view');
    expect(calls[0]?.searchParams.get('name')).toBe('Road trip');
    expect(calls[0]?.searchParams.getAll('songId')).toEqual(['song-1', 'song-2']);
  });

  it('renames and changes visibility through updatePlaylist', async () => {
    const calls = captureFetch({});
    await updatePlaylist(server, 'pl-1', { name: 'Evening mix', public: true });

    expect(calls[0]?.pathname).toBe('/rest/updatePlaylist.view');
    expect(calls[0]?.searchParams.get('playlistId')).toBe('pl-1');
    expect(calls[0]?.searchParams.get('name')).toBe('Evening mix');
    expect(calls[0]?.searchParams.get('public')).toBe('true');
  });

  it('deletes by id', async () => {
    const calls = captureFetch({});
    await deletePlaylist(server, 'pl-1');

    expect(calls[0]?.pathname).toBe('/rest/deletePlaylist.view');
    expect(calls[0]?.searchParams.get('id')).toBe('pl-1');
  });
});
