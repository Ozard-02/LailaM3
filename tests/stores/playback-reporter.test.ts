import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerConfig, Track } from '@/core/models';
import type { PlaybackReport } from '@/core/subsonic/client';
import { useAuthStore } from '@/stores/auth';
import {
  clearLastPlay,
  finishPlaybackReport,
  markPlay,
  observePlaybackReport,
} from '@/stores/player/session';

const mocks = vi.hoisted(() => ({
  reportPlayback: vi.fn(
    async (_config: ServerConfig, _report: PlaybackReport) => undefined,
  ),
  scrobble: vi.fn(async () => undefined),
  supportsPlaybackReport: vi.fn(async () => true),
}));

vi.mock('@/core/subsonic/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/subsonic/client')>();
  return {
    ...actual,
    reportPlayback: mocks.reportPlayback,
    scrobble: mocks.scrobble,
  };
});

vi.mock('@/services/navidromeFeatures', () => ({
  supportsPlaybackReport: mocks.supportsPlaybackReport,
  clearNavidromeFeatures: vi.fn(),
}));

vi.mock('@/services/query', () => ({
  queryClient: { invalidateQueries: vi.fn(async () => undefined) },
}));

const server: ServerConfig = {
  url: 'https://music.example.com',
  username: 'laila',
  authMode: 'apiKey',
  apiKey: 'key',
  serverType: 'navidrome',
  serverVersion: '0.65.0',
};

const track: Track = {
  id: 'song-1',
  title: 'First Light',
  artist: 'Aria North',
  duration: 120,
};

async function settle(): Promise<void> {
  await vi.waitFor(() => {
    if (mocks.supportsPlaybackReport.mock.calls.length === 0) {
      throw new Error('feature probe not called');
    }
  });
  await vi.waitFor(() => {
    if (mocks.reportPlayback.mock.calls.length < 2) {
      throw new Error('playback reports not queued');
    }
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.supportsPlaybackReport.mockResolvedValue(true);
  useAuthStore.setState({ server });
  finishPlaybackReport();
  clearLastPlay();
});

afterEach(() => {
  finishPlaybackReport();
  clearLastPlay();
});

describe('playback reporter', () => {
  it('reports starting/playing, then pause, resume, seek and stop', async () => {
    markPlay(track);
    await settle();

    observePlaybackReport('playing', 3);
    observePlaybackReport('paused', 10);
    observePlaybackReport('playing', 10);
    observePlaybackReport('playing', 40);
    finishPlaybackReport();
    await vi.waitFor(() => {
      expect(mocks.reportPlayback).toHaveBeenCalledTimes(6);
    });

    const reports = mocks.reportPlayback.mock.calls.map(
      ([, report]) =>
        `${report.state}:${report.positionMs}:${report.ignoreScrobble}`,
    );
    expect(reports).toEqual([
      'starting:0:true',
      'playing:0:true',
      'paused:10000:true',
      'playing:10000:true',
      'playing:40000:true',
      'stopped:40000:true',
    ]);
  });

  it('does not probe or report for a non-Navidrome server', async () => {
    useAuthStore.setState({ server: { ...server, serverType: 'gonic' } });
    markPlay(track);
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.supportsPlaybackReport).not.toHaveBeenCalled();
    expect(mocks.reportPlayback).not.toHaveBeenCalled();
  });

  it('does not start a stale session when the feature probe resolves late', async () => {
    let release: (() => void) | undefined;
    mocks.supportsPlaybackReport.mockImplementation(
      () => new Promise<boolean>((resolve) => {
        release = () => resolve(true);
      }),
    );

    markPlay(track);
    finishPlaybackReport();
    release?.();
    await Promise.resolve();
    await Promise.resolve();

    expect(mocks.reportPlayback).not.toHaveBeenCalled();
  });
});
