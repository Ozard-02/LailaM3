import type { Playlist } from '@/core/models';

export function playlistShortcutId(playlistId: string): string {
  return `shuffle-playlist-${playlistId}`;
}

export async function publishAppShortcuts(_playlists: Playlist[]): Promise<void> {}
export async function clearAppShortcuts(): Promise<void> {}
export async function reportAppShortcutUsed(_id: string | undefined): Promise<void> {}