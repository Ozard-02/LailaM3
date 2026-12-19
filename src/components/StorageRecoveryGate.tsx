import { reloadAppAsync } from 'expo';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getStorageRecoverySnapshot,
  subscribeStorageRecovery,
} from '@/services/storageRecovery';
import {
  resetLocalStorageDatabase,
  restoreLatestStorageBackup,
} from '@/services/storageRestore';
import { useTheme } from '@/theme/ThemeProvider';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { AlertTriangle } from '@/ui/icons';
import { Text } from '@/ui/Text';

function restart(): void {
  if (Platform.OS === 'web') {
    window.location.reload();
    return;
  }
  void reloadAppAsync('local storage recovery').catch(() => undefined);
}

/**
 * A migrated database that will not open must not fall back to stale JSON
 * behind the user's back. This gate replaces the app until a restart retries
 * the database; downloads and sidecars are left untouched.
 */
export function StorageRecoveryGate({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const recovery = useSyncExternalStore(
    subscribeStorageRecovery,
    getStorageRecoverySnapshot,
    getStorageRecoverySnapshot,
  );
  const [action, setAction] = useState<'restore' | 'reset' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const busy = action !== null;

  if (!recovery.required) return <>{children}</>;

  const run = async (kind: 'restore' | 'reset') => {
    setAction(kind);
    setActionError(null);
    try {
      if (kind === 'restore') await restoreLatestStorageBackup();
      else await resetLocalStorageDatabase();
      setAction(null);
      restart();
    } catch {
      setAction(null);
      setActionError(
        kind === 'restore'
          ? 'Could not restore a backup. Downloads were not deleted; restart Laila and try again.'
          : 'Could not rebuild the local database. Downloads were not deleted; restart Laila and try again.',
      );
    }
  };

  const confirmRestore = () => {
    Alert.alert(
      'Restore latest backup?',
      'The local database will be replaced by the newest backup. Downloads and audio files are not deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restore', style: 'destructive', onPress: () => void run('restore') },
      ],
    );
  };

  const confirmReset = () => {
    Alert.alert(
      'Rebuild local database?',
      'The failed database is deleted and recreated from downloaded files. Queue, pins and settings will be lost; audio files and backups are not deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Rebuild', style: 'destructive', onPress: () => void run('reset') },
      ],
    );
  };

  return (
    <View
      testID="storage-recovery"
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={[
        styles.root,
        {
          backgroundColor: theme.colors.background,
          paddingTop: insets.top + 24,
          paddingBottom: insets.bottom + 24,
        },
      ]}
    >
      <EmptyState
        title="Local storage needs attention"
        message="Laila could not open its local database. Downloads and saved state have not been deleted. Restart the app, restore the newest local backup, or rebuild the database from downloaded files if it keeps failing."
        icon={<AlertTriangle size={30} color={theme.colors.danger} />}
        action={
          <View style={styles.actions}>
            <Button label="Restart Laila" onPress={restart} disabled={busy} />
            {Platform.OS !== 'web' ? (
              <>
                <Button
                  label="Restore latest backup"
                  variant="secondary"
                  onPress={confirmRestore}
                  loading={action === 'restore'}
                  disabled={busy}
                />
                <Button
                  label="Rebuild local database"
                  variant="danger"
                  onPress={confirmReset}
                  loading={action === 'reset'}
                  disabled={busy}
                />
              </>
            ) : null}
            {actionError ? (
              <Text variant="caption" tone="danger" style={styles.error}>
                {actionError}
              </Text>
            ) : null}
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  actions: {
    alignItems: 'center',
    gap: 10,
  },
  error: {
    textAlign: 'center',
    maxWidth: 360,
  },
});
