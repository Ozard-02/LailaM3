import { md5 } from 'js-md5';
import type { Playlist } from '@/core/models';
import { logger } from '@/core/utils/logger';
import {
  clearNativeShortcuts,
  reportNativeShortcutUsed,
  setNativeShortcuts,
  shortcutsAvailable,
} from '../../modules/shortcuts';

const MAX_PLAYLISTS = 4;

export function playlistShortcutId(playlistId: string): string {
  return `shuffle-playlist-${md5(playlistId)}`;
}

export interface AppShortcut {
  id: string;
  name: string;
  shortName: string;
  playlistId?: string;
}

/**
 * Pinned playlists become Android long-press shortcuts (and are visible to
 * Samsung Routines). Pin the playlist you want to shuffle from a routine.
 */
export async function publishAppShortcuts(playlists: Playlist[]): Promise<void> {
  if (!shortcutsAvailable()) return;
  const seen = new Set<string>();
  const items: AppShortcut[] = [];
  for (const playlist of playlists) {
    if (items.length >= MAX_PLAYLISTS) break;
    if (seen.has(playlist.id)) continue;
    seen.add(playlist.id);
    const name = playlist.name?.trim() || 'Playlist';
    items.push({
      id: playlistShortcutId(playlist.id),
      name: `Shuffle ${name}`,
      shortName: name,
      playlistId: playlist.id,
    });
  }
  try {
    await setNativeShortcuts(items);
  } catch (error) {
    logger.warn('Could not publish Android shortcuts', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function clearAppShortcuts(): Promise<void> {
  try {
    await clearNativeShortcuts();
  } catch (error) {
    logger.warn('Could not clear Android shortcuts', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function reportAppShortcutUsed(id: string | undefined): Promise<void> {
  if (!id) return;
  try {
    await reportNativeShortcutUsed(id);
  } catch {
    // Reporting is best effort; playback must not fail because of it.
  }
}
