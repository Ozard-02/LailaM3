import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerConfig } from '@/core/models';
import type { MixPlan } from '@/core/playlist/mixPlan';
import { PasswordRequiredError } from '@/services/navidromeAuth';
import { generateMixPlaylists } from '@/services/mixPlaylists';

const plan: MixPlan = {
  key: 'morning',
  name: 'Morning',
  description: 'Tracks you reach for before noon.',
  tag: '#laila-mix:morning',
  playCount: 2,
  tracks: [
    { id: 'song-1', title: 'First Light' },
    { id: 'song-2', title: 'Slow Motion' },
  ],
};

const mocks = vi.hoisted(() => ({
  loadHistory: vi.fn(),
  getPlaylists: vi.fn(),
  getPlaylist: vi.fn(),
  createPlaylist: vi.fn(),
  updatePlaylist: vi.fn(),
  deletePlaylist: vi.fn(),
  buildMixPlan: vi.fn(),
  loadPreciseSessions: vi.fn(),
}));

vi.mock('@/services/navidromeHistory', () => ({
  loadHistory: mocks.loadHistory,
}));

vi.mock('@/services/segueStats', () => ({
  loadPreciseSessions: mocks.loadPreciseSessions,
}));

vi.mock('@/core/playlist/mixPlan', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/playlist/mixPlan')>();
  return {
    ...actual,
    buildMixPlan: mocks.buildMixPlan,
  };
});

vi.mock('@/core/subsonic/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/subsonic/client')>();
  return {
    ...actual,
    getPlaylists: mocks.getPlaylists,
    getPlaylist: mocks.getPlaylist,
    createPlaylist: mocks.createPlaylist,
    updatePlaylist: mocks.updatePlaylist,
    deletePlaylist: mocks.deletePlaylist,
  };
});

const server: ServerConfig = {
  url: 'https://music.example.com',
  username: 'laila',
  authMode: 'apiKey',
  apiKey: 'key',
  serverType: 'navidrome',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadHistory.mockResolvedValue({ plays: [], truncated: false });
  mocks.loadPreciseSessions.mockRejectedValue(new Error('no hub'));
  mocks.buildMixPlan.mockReturnValue([plan]);
  mocks.getPlaylists.mockResolvedValue([]);
  mocks.getPlaylist.mockResolvedValue({ id: 'pl-1', songs: [] });
  mocks.createPlaylist.mockResolvedValue({ id: 'pl-new' });
  mocks.updatePlaylist.mockResolvedValue(undefined);
  mocks.deletePlaylist.mockResolvedValue(undefined);
});

describe('mood mix playlist writer', () => {
  it('creates tagged playlists with the planned tracks', async () => {
    const result = await generateMixPlaylists(server, { remember: false });

    expect(mocks.createPlaylist).toHaveBeenCalledWith(
      server,
      { name: 'Morning', songIds: ['song-1', 'song-2'] },
      undefined,
    );
    expect(mocks.updatePlaylist).toHaveBeenCalledWith(
      server,
      'pl-new',
      { comment: 'Tracks you reach for before noon. #laila-mix:morning' },
      undefined,
    );
    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
    expect(result.failed).toEqual([]);
  });

  it('feeds precise playback into the planner when the hub is available', async () => {
    const playedAt = Date.now() - 2 * 24 * 60 * 60 * 1000;
    mocks.loadHistory.mockResolvedValue({
      plays: [
        {
          scrobbleId: 1,
          trackId: 'song-1',
          playedAt,
          track: { id: 'song-1', title: 'First Light', duration: 180 },
          metadataMissing: false,
        },
      ],
      truncated: false,
    });
    mocks.loadPreciseSessions.mockResolvedValue([
      {
        id: 'session-1',
        deviceName: 'Laila · Tablet',
        track: { id: 'song-1', title: 'First Light', durationMs: 180_000 },
        startedAt: playedAt,
        endedAt: playedAt + 180_000,
        listenedMs: 180_000,
        positionMs: 180_000,
        completed: true,
        skipped: false,
      },
    ]);

    await generateMixPlaylists(server, { remember: false });

    const plays = mocks.buildMixPlan.mock.calls[0]?.[0] as
      | { precise?: boolean; listenedMs?: number; skipped?: boolean; countsAsPlay?: boolean }[]
      | undefined;
    expect(plays?.[0]).toMatchObject({
      precise: true,
      listenedMs: 180_000,
      skipped: false,
      countsAsPlay: true,
    });
  });

  it('updates a tagged playlist in place', async () => {
    mocks.getPlaylists.mockResolvedValue([
      {
        id: 'pl-1',
        name: 'Morning',
        comment: '#laila-mix:morning',
        readonly: false,
        songs: [],
      },
    ]);
    mocks.getPlaylist.mockResolvedValue({
      id: 'pl-1',
      songs: [{ id: 'old-1' }, { id: 'old-2' }],
    });

    const result = await generateMixPlaylists(server, { remember: false });

    const updates = mocks.updatePlaylist.mock.calls.map((call) => call[2]);
    expect(updates[0]).toEqual({ songIndexToRemove: [0, 1] });
    expect(updates[1]).toEqual({ songIdToAdd: ['song-1', 'song-2'] });
    expect(updates[2]).toEqual({
      comment: 'Tracks you reach for before noon. #laila-mix:morning',
    });
    expect(result.updated).toBe(1);
    expect(result.created).toBe(0);
  });

  it('does not write a playlist that is already up to date', async () => {
    mocks.getPlaylists.mockResolvedValue([
      {
        id: 'pl-1',
        name: 'Morning',
        comment: 'Tracks you reach for before noon. #laila-mix:morning',
        readonly: false,
      },
    ]);
    mocks.getPlaylist.mockResolvedValue({
      id: 'pl-1',
      songs: [{ id: 'song-1' }, { id: 'song-2' }],
    });

    const result = await generateMixPlaylists(server, { remember: false });

    expect(mocks.updatePlaylist).not.toHaveBeenCalled();
    expect(result.unchanged).toBe(1);
    expect(result.updated).toBe(0);
  });

  it('does not claim an untagged playlist with the same name', async () => {
    mocks.getPlaylists.mockResolvedValue([
      { id: 'pl-user', name: 'Morning', comment: 'my own playlist', readonly: false },
    ]);

    const result = await generateMixPlaylists(server, { remember: false });

    expect(mocks.createPlaylist).not.toHaveBeenCalled();
    expect(result.skipped).toBe(1);
  });

  it('leaves read-only tagged playlists alone', async () => {
    mocks.getPlaylists.mockResolvedValue([
      {
        id: 'pl-1',
        name: 'Morning',
        comment: '#laila-mix:morning',
        readonly: true,
      },
    ]);

    const result = await generateMixPlaylists(server, { remember: false });

    expect(mocks.updatePlaylist).not.toHaveBeenCalled();
    expect(result.skipped).toBe(1);
  });

  it('propagates the password prompt from the history loader', async () => {
    mocks.loadHistory.mockRejectedValue(new PasswordRequiredError());

    await expect(
      generateMixPlaylists(server, { remember: false }),
    ).rejects.toBeInstanceOf(PasswordRequiredError);
  });
});
