import { describe, expect, it } from 'vitest';
import {
  addDownloadedTracks,
  emptyOfflineIndex,
} from '@/core/offline';

const track = (id: string, coverArt?: string) => ({ id, title: `Track ${id}`, coverArt });

describe('addDownloadedTracks', () => {
  it('inserts a whole batch in one copy', () => {
    let index = emptyOfflineIndex();
    const before = index.tracks;
    index = addDownloadedTracks(index, [
      { track: track('a'), fileUri: 'file:///a.flac', size: 10, extension: 'flac' },
      { track: track('b'), fileUri: 'file:///b.flac', size: 20, extension: 'flac' },
    ]);
    expect(index.tracks).not.toBe(before);
    expect(index.tracks.a?.size).toBe(10);
    expect(index.tracks.b?.size).toBe(20);
    expect(addDownloadedTracks(index, [])).toBe(index);
  });
});
