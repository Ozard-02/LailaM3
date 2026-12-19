import type { Playlist } from '../models';

export const SMART_TAG_PREFIX = '#laila-smart:';

const ORDER = ['top', 'deep', 'second', 'rediscover', 'repeat', 'fresh', 'genre-', 'mood-', 'tempo'];

/** True when the server generated this playlist. */
export function isSmartPlaylist(playlist: Pick<Playlist, 'comment'>): boolean {
  return Boolean(playlist.comment?.includes(SMART_TAG_PREFIX));
}

export function smartPlaylistKey(playlist: Pick<Playlist, 'comment'>): string {
  const comment = playlist.comment ?? '';
  const index = comment.indexOf(SMART_TAG_PREFIX);
  if (index < 0) return '';
  const value = comment.slice(index + SMART_TAG_PREFIX.length);
  return value.split(/\s/, 1)[0] ?? '';
}

/** Strip the server's grouping prefix so a pill reads naturally. */
export function smartPlaylistLabel(playlist: Pick<Playlist, 'name'>): string {
  return playlist.name.replace(/^Laila\s*[·-]\s*/, '').trim() || playlist.name;
}

function rank(playlist: Pick<Playlist, 'comment'>): number {
  const key = smartPlaylistKey(playlist);
  for (let index = 0; index < ORDER.length; index += 1) {
    const prefix = ORDER[index] as string;
    if (key === prefix || (prefix.endsWith('-') && key.startsWith(prefix))) return index;
  }
  return ORDER.length;
}

/** Stable, meaningful order for the Home pill row. */
export function sortSmartPlaylists<T extends Pick<Playlist, 'comment' | 'name'>>(playlists: T[]): T[] {
  return [...playlists].sort((left, right) => {
    const difference = rank(left) - rank(right);
    if (difference !== 0) return difference;
    return smartPlaylistLabel(left).localeCompare(smartPlaylistLabel(right));
  });
}
