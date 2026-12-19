import { describe, expect, it } from 'vitest';
import { parseOfflinePersisted } from '@/core/offline/schema';

function persisted(overrides: Record<string, unknown> = {}) {
  return {
    state: {
      index: {
        version: 1,
        tracks: {
          t1: {
            track: {
              id: 't1',
              title: 'First Light',
              artist: 'Aria North',
              album: 'A Quiet Place',
            },
            fileUri: 'file:///t1.flac',
            size: 100,
            extension: 'flac',
            downloadedAt: 1,
          },
        },
        collections: {
          'pl-1': {
            id: 'pl-1',
            type: 'playlist',
            name: 'Evening',
            trackIds: ['t1'],
            downloadedAt: 1,
          },
        },
        covers: {
          'cover-1': {
            fileUri: 'file:///cover-1.jpg',
            size: 10,
            downloadedAt: 1,
          },
        },
      },
      offlineMode: true,
    },
    version: 1,
    ...overrides,
  };
}

describe('parseOfflinePersisted', () => {
  it('accepts the Zustand persist wrapper', () => {
    const parsed = parseOfflinePersisted(persisted());
    expect(parsed?.offlineMode).toBe(true);
    expect(parsed?.index.tracks.t1?.track.title).toBe('First Light');
    expect(parsed?.index.collections['pl-1']?.trackIds).toEqual(['t1']);
  });

  it('accepts the legacy direct shape', () => {
    const value = persisted();
    const parsed = parseOfflinePersisted(value.state);
    expect(parsed?.index.tracks.t1?.track.id).toBe('t1');
  });

  it('normalises a missing title from name or id', () => {
    const value = persisted();
    const track = value.state.index.tracks.t1;
    delete (track.track as { title?: string }).title;
    (track.track as { name?: string }).name = 'Named track';
    const parsed = parseOfflinePersisted(value);
    expect(parsed?.index.tracks.t1?.track.title).toBe('Named track');
  });

  it('rejects malformed payloads', () => {
    expect(parseOfflinePersisted(null)).toBeNull();
    expect(parseOfflinePersisted({ state: { index: {}, offlineMode: true } })).toBeNull();
    expect(
      parseOfflinePersisted({
        state: { index: { tracks: {}, collections: {}, covers: {} }, offlineMode: 'yes' },
      }),
    ).toBeNull();
  });
});
