import { useEffect } from 'react';
import { Platform } from 'react-native';
import { audioEngine } from '@/services/audio';
import { useAuthStore } from '@/stores/auth';
import { useCurrentTrack, usePlayerStore } from '@/stores/player';
import { paletteCoverUrl } from '@/theme/palette';
import { useTheme } from '@/theme/ThemeProvider';

export function PlayerBridge() {
  const track = useCurrentTrack();
  const server = useAuthStore((state) => state.server);
  const theme = useTheme();
  const performanceMode = theme.performanceMode;
  const setArtworkFromUrl = theme.setArtworkFromUrl;
  const resetArtwork = theme.resetArtwork;

  useEffect(() => {
    const unsubscribe = audioEngine.subscribe((state) => {
      usePlayerStore.getState()._syncFromEngine(state);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const unregister = audioEngine.setAutoAdvanceHandler?.((transition) => {
      return usePlayerStore.getState()._handleAutoAdvance(transition);
    });
    return unregister;
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    return audioEngine.setRemoteHandlers?.({
      next: () => usePlayerStore.getState().next(),
      previous: () => usePlayerStore.getState().previous(),
    });
  }, []);

  useEffect(() => {
    if (performanceMode) return;
    if (track?.coverArt && server) {
      setArtworkFromUrl(paletteCoverUrl(server, track.coverArt));
    } else {
      resetArtwork();
    }
  }, [performanceMode, track?.coverArt, server, setArtworkFromUrl, resetArtwork]);

  return null;
}
