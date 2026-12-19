import { describe, expect, it } from 'vitest';
import type { OfflineCollection, OfflineCover, OfflineTrack } from '@/core/offline';
import {
  collectionFromRow,
  coverFromRow,
  downloadRow,
  offlineTrackFromRows,
  trackRow,
} from '@/core/storage/offlineRows';

const entry: OfflineTrack = {
  track: {
    id: 't1',
    title: 'First Light',
    artist: 'Aria North',
    album: 'A Quiet Place',
    albumId: 'al-1',
    coverArt: 'cover-1',
    duration: 180,
    track: 1,
    suffix: 'flac',
    size: 100,
  },
  fileUri: 'file:///t1.flac',
  size: 100,
  extension: 'flac',
  downloadedAt: 1700000000000,
};

describe('offline row mappers', () => {
  it('round-trips a downloaded track', () => {
    const restored = offlineTrackFromRows(trackRow(entry), downloadRow(entry));
    expect(restored).toEqual(entry);
  });

  it('falls back to columns if payload JSON is broken', () => {
    const row = trackRow(entry);
    row.payload_json = '{not-json';
    const restored = offlineTrackFromRows(row, downloadRow(entry));
    expect(restored.track.id).toBe('t1');
    expect(restored.track.title).toBe('First Light');
    expect(restored.track.albumId).toBe('al-1');
  });

  it('maps collections and covers', () => {
    const collection: OfflineCollection = {
      id: 'pl-1',
      type: 'playlist',
      name: 'Evening',
      trackIds: ['t1', 't2'],
      coverArt: 'cover-1',
      downloadedAt: 1700000000000,
    };
    expect(
      collectionFromRow(
        {
          id: collection.id,
          type: collection.type,
          name: collection.name,
          cover_art: collection.coverArt ?? null,
          downloaded_at: collection.downloadedAt,
          updated_at: collection.downloadedAt,
        },
        collection.trackIds,
      ),
    ).toEqual(collection);

    const cover: OfflineCover = {
      fileUri: 'file:///cover-1.jpg',
      size: 10,
      downloadedAt: 1700000000000,
    };
    expect(
      coverFromRow({
        cover_art: 'cover-1',
        file_uri: cover.fileUri,
        size: cover.size,
        downloaded_at: cover.downloadedAt,
      }),
    ).toEqual(cover);
  });
});
