import type { Playlist } from '@/core/models';

export interface PlaylistAccessOptions {
  /** Playlist writes need the server; offline is always read-only. */
  offline?: boolean;
}

/**
 * Whether the current user may rename, fill, change visibility of or delete a
 * playlist. OpenSubsonic only lets the owner edit, and synced M3U/smart
 * playlists (`readonly`) are rejected by the server regardless of owner.
 */
export function canEditPlaylist(
  playlist: Pick<Playlist, 'owner' | 'readonly'>,
  username: string | undefined,
  options: PlaylistAccessOptions = {},
): boolean {
  if (options.offline) return false;
  if (playlist.readonly) return false;
  if (!username) return false;
  return !playlist.owner || playlist.owner === username;
}

export const canDeletePlaylist = canEditPlaylist;
