import { describe, expect, it } from 'vitest';
import {
  addCollection,
  addDownloadedTrack,
  emptyOfflineIndex,
  restoreManifestCollections,
  type OfflineCollection,
  type OfflineIndex,
} from '@/core/offline';

function indexWithTracks(ids: string[]): OfflineIndex {
  return ids.reduce(
    (index, id) =>
      addDownloadedTrack(index, { id, title: id }, `file:///${id}.flac`, 10, 'flac'),
    emptyOfflineIndex(),
  );
}

function collection(overrides: Partial<OfflineCollection> = {}): OfflineCollection {
  return {
    id: 'pl-1',
    type: 'playlist',
    name: 'Evening',
    trackIds: ['a', 'b'],
    downloadedAt: 1,
    ...overrides,
  };
}

describe('restoreManifestCollections', () => {
  it('restores a collection whose index entry was lost', () => {
    const restored = restoreManifestCollections(indexWithTracks(['a', 'b']), [
      collection(),
    ]);

    expect(restored.collections['pl-1']).toMatchObject({
      id: 'pl-1',
      type: 'playlist',
      name: 'Evening',
      trackIds: ['a', 'b'],
    });
  });

  it('filters missing/duplicate tracks and drops empty collections', () => {
    const restored = restoreManifestCollections(indexWithTracks(['a']), [
      collection({ trackIds: ['a', 'missing', 'a', 'b'] }),
      collection({ id: 'pl-empty', trackIds: ['missing'] }),
    ]);

    expect(restored.collections['pl-1']?.trackIds).toEqual(['a']);
    expect(restored.collections['pl-empty']).toBeUndefined();
  });

  it('keeps the index collection when both exist', () => {
    const index = addCollection(indexWithTracks(['a', 'b']), {
      id: 'pl-1',
      type: 'playlist',
      name: 'From index',
      trackIds: ['a'],
    });
    const restored = restoreManifestCollections(index, [
      collection({ name: 'From manifest', trackIds: ['a', 'b'] }),
    ]);

    expect(restored.collections['pl-1']?.name).toBe('From index');
    expect(restored.collections['pl-1']?.trackIds).toEqual(['a']);
  });

  it('supports multiple collections sharing a track', () => {
    const restored = restoreManifestCollections(indexWithTracks(['a', 'b']), [
      collection({ id: 'al-1', type: 'album', name: 'Album', trackIds: ['a', 'b'] }),
      collection({ id: 'pl-1', type: 'playlist', name: 'Playlist', trackIds: ['b'] }),
    ]);

    expect(restored.collections['al-1']?.trackIds).toEqual(['a', 'b']);
    expect(restored.collections['pl-1']?.trackIds).toEqual(['b']);
  });
});
