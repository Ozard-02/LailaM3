import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import type { StorageDiagnostics } from '@/core/storage/health';
import { loadStorageDiagnostics } from '@/services/storageDiagnostics';

/** SQLite diagnostics for Settings → Downloads & storage; Android only. */
export function useStorageDiagnostics(): StorageDiagnostics | null {
  const [storage, setStorage] = useState<StorageDiagnostics | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let cancelled = false;
    void loadStorageDiagnostics().then((value) => {
      if (!cancelled) setStorage(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return storage;
}
