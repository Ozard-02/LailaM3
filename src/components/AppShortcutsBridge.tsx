import { useEffect } from 'react';
import { serverKey } from '@/core/queryKeys';
import { publishAppShortcuts } from '@/services/appShortcuts';
import { useAuthStore } from '@/stores/auth';
import { usePinsStore } from '@/stores/pins';

/**
 * Android long-press shortcuts mirror the pinned playlists; pinning a playlist
 * makes "Shuffle <name>" available in the launcher and in Samsung Routines.
 */
export function AppShortcutsBridge() {
  const server = useAuthStore((state) => state.server);
  const key = serverKey(server);
  const playlists = usePinsStore((state) => state.playlists);

  useEffect(() => {
    // Keep the library shortcut even before sign-in: tapping it opens login.
    void publishAppShortcuts(server ? playlists : []);
    // `key` already changes with the server identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, playlists]);

  return null;
}
