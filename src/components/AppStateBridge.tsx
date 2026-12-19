import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { Image } from 'expo-image';
import { flushPersistedState } from '@/adapters/storage/coalesced';
import { resolvePerformanceMode } from '@/core/device-tier';
import { isLowMemoryRuntime } from '@/services/device';
import { useSettingsStore } from '@/stores/settings';
import { useUIStore } from '@/stores/ui';
import { useAuthStore } from '@/stores/auth';
import { keepSessionAlive } from '@/services/navidromeAuth';

/** Low-memory devices drop decoded covers when the app leaves the foreground. */
function clearImageCacheInPerformanceMode() {
  if (Platform.OS === 'web') return;
  const { performanceMode } = useSettingsStore.getState();
  if (!resolvePerformanceMode(performanceMode, isLowMemoryRuntime())) return;
  void Image.clearMemoryCache();
}

/**
 * Tracks foreground/background so animations and non-essential work can stop.
 * Audio, downloads and the Segue session intentionally keep running.
 *
 * Persisted state is coalesced (see `coalesced.ts`), so leaving the foreground
 * also flushes any pending write: a backgrounded app must not hold a queue or
 * download-index change in memory.
 */
export function AppStateBridge() {
  useEffect(() => {
    const setForeground = (value: boolean) => {
      useUIStore.getState().setForeground(value);
      if (value) {
        const auth = useAuthStore.getState();
        if (auth.server) void keepSessionAlive(auth.server, auth.remember);
      } else {
        void flushPersistedState();
        clearImageCacheInPerformanceMode();
      }
    };

    if (Platform.OS === 'web') {
      if (typeof document === 'undefined') return;
      const onVisibility = () => setForeground(document.visibilityState === 'visible');
      const onPageHide = () => void flushPersistedState();
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pagehide', onPageHide);
      onVisibility();
      return () => {
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('pagehide', onPageHide);
      };
    }

    setForeground(AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', (state) =>
      setForeground(state === 'active'),
    );
    return () => subscription.remove();
  }, []);

  return null;
}
