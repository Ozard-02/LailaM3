import { useLocalSearchParams, useRouter } from 'expo-router';
import type { Track } from '@/core/models';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { getPlaylist } from '@/core/subsonic/client';
import { logger } from '@/core/utils/logger';
import { reportAppShortcutUsed } from '@/services/appShortcuts';
import { setPendingShortcut } from '@/services/pendingShortcut';
import { offlineRepository } from '@/services/offlineRepository';
import { isServerUsable, useAuthStore } from '@/stores/auth';
import { useEffectiveOffline } from '@/stores/offline';
import { usePlayerStore } from '@/stores/player';
import { Button } from '@/ui/Button';
import { ErrorNotice } from '@/ui/ErrorNotice';
import { Text } from '@/ui/Text';

/**
 * Entry point for Android long-press shortcuts and Samsung Routines.
 * `laila:///shuffle?target=library` or `...&target=playlist&id=...`.
 */
export default function ShuffleShortcutScreen() {
  const router = useRouter();
  const { target, id, shortcut } = useLocalSearchParams<{
    target?: string;
    id?: string;
    shortcut?: string;
  }>();
  const server = useAuthStore((state) => state.server);
  const offline = useEffectiveOffline();
  const playRandom = usePlayerStore((state) => state.playRandom);
  const playShuffled = usePlayerStore((state) => state.playShuffled);
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [authReady, setAuthReady] = useState(() => useAuthStore.persist.hasHydrated());

  useEffect(() => {
    if (authReady) return;
    return useAuthStore.persist.onFinishHydration(() => setAuthReady(true));
  }, [authReady]);

  useEffect(() => {
    if (!authReady || started.current) return;
    if (!server || !isServerUsable(server)) {
      setPendingShortcut({ target, id, shortcut });
      router.replace('/login');
      return;
    }
    started.current = true;
    void (async () => {
      void reportAppShortcutUsed(shortcut);
      try {
        if (target === 'playlist') {
          if (!id) throw new Error('This shortcut has no playlist.');
          let tracks: Track[] = [];
          if (offline) {
            const playlist = await offlineRepository.getPlaylist(id);
            if (!playlist) throw new Error('This playlist is not downloaded.');
            tracks = playlist.songs ?? [];
          } else {
            const playlist = await getPlaylist(server, id);
            tracks = playlist.songs ?? [];
          }
          if (!tracks.length) throw new Error('This playlist has no songs.');
          const ok = await playShuffled(tracks);
          if (!ok) throw new Error('Nothing to shuffle: every track is excluded.');
        } else {
          const ok = await playRandom();
          if (!ok) {
            throw new Error(
              'No songs to shuffle. Check the server library or the exclusive playlists.',
            );
          }
        }
        router.replace('/player');
      } catch (cause) {
        const message =
          cause instanceof Error ? cause.message : 'Could not start the shuffle.';
        logger.warn('Android shortcut shuffle failed', { target, error: message });
        setError(message);
      } finally {
        setBusy(false);
      }
    })();
  }, [
    authReady,
    id,
    offline,
    playRandom,
    playShuffled,
    router,
    server,
    shortcut,
    target,
  ]);

  return (
    <Screen title="Shuffle" subtitle="Android shortcut">
      <View style={styles.body}>
        {busy && !error ? <Text tone="secondary">Starting shuffle…</Text> : null}
        {error ? (
          <>
            <ErrorNotice message={error} />
            <Button label="Open library" onPress={() => router.replace('/')} />
          </>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: 16,
    paddingTop: 12,
  },
});
