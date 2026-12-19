import { describe, expect, it } from 'vitest';
import {
  isSmartPlaylist,
  smartPlaylistKey,
  smartPlaylistLabel,
  sortSmartPlaylists,
} from '@/core/playlist/smart';

describe('smart playlist tags', () => {
  it('recognizes only the smart namespace', () => {
    expect(isSmartPlaylist({ comment: '#laila-smart:top' })).toBe(true);
    expect(isSmartPlaylist({ comment: 'description #laila-smart:mood-calm' })).toBe(true);
    expect(isSmartPlaylist({ comment: '#laila-mix:morning' })).toBe(false);
    expect(isSmartPlaylist({})).toBe(false);
  });

  it('extracts the key and strips the grouping prefix', () => {
    expect(smartPlaylistKey({ comment: '#laila-smart:genre-rap' })).toBe('genre-rap');
    expect(smartPlaylistKey({ comment: '#laila-smart:top · description' })).toBe('top');
    expect(smartPlaylistLabel({ name: 'Laila · Top played' })).toBe('Top played');
    expect(smartPlaylistLabel({ name: 'Laila - Deep cuts' })).toBe('Deep cuts');
    expect(smartPlaylistLabel({ name: 'Own playlist' })).toBe('Own playlist');
  });

  it('orders the generated families for the Home row', () => {
    const ordered = sortSmartPlaylists([
      { name: 'Laila · Tempo', comment: '#laila-smart:tempo' },
      { name: 'Laila · Mood · Calm', comment: '#laila-smart:mood-calm' },
      { name: 'Laila · Genre · Rap', comment: '#laila-smart:genre-rap' },
      { name: 'Laila · Top played', comment: '#laila-smart:top' },
      { name: 'Laila · Deep cuts', comment: '#laila-smart:deep' },
    ]);
    expect(ordered.map((playlist) => smartPlaylistKey(playlist))).toEqual([
      'top',
      'deep',
      'genre-rap',
      'mood-calm',
      'tempo',
    ]);
  });
});
