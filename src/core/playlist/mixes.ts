import type { Playlist } from '../models';

/**
 * Server-side mood mixes are ordinary playlists tagged in the comment:
 *
 *   #laila-mix                 generic mix
 *   #laila-mix:morning         a specific mood/filter
 *
 * The server and the app share this contract, so the Library can build its
 * filters without knowing which producer created the playlist.
 */
const MIX_TAG = /(?:^|\s)#laila-mix(?::([a-z0-9][a-z0-9-]*))?(?=\s|$)/i;

export function mixMood(playlist: Pick<Playlist, 'comment'>): string | null {
  const match = MIX_TAG.exec(playlist.comment ?? '');
  if (!match) return null;
  return match[1]?.toLowerCase() ?? 'mix';
}

export function isMixPlaylist(playlist: Pick<Playlist, 'comment'>): boolean {
  return mixMood(playlist) !== null;
}

/** Human label for a tag value such as `on-repeat` → `On Repeat`. */
export function mixMoodLabel(mood: string): string {
  return mood
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/** Removes the mix tag from a user-visible playlist comment. */
export function withMixTagHidden(comment: string | undefined): string {
  return (comment ?? '').replace(MIX_TAG, ' ').replace(/\s+/g, ' ').trim();
}
