import { onlineManager } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useOfflineStore } from '@/stores/offline';

export function OfflineBridge() {
  // The offline store hydrates from SQLite/JSON and runs its file/manifest
  // recovery in `onRehydrateStorage`; this bridge only owns online state.
  useEffect(() => {
    // Pause server queries while offline (manual or no network); they resume
    // automatically when the mode is turned off or the connection returns.
    const apply = (state: ReturnType<typeof useOfflineStore.getState>) => {
      onlineManager.setOnline(!(state.offlineMode || state.networkOffline));
    };
    apply(useOfflineStore.getState());
    return useOfflineStore.subscribe(apply);
  }, []);

  return null;
}
