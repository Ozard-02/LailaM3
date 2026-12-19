import { useRouter } from 'expo-router';
import { Platform, StyleSheet, View } from 'react-native';
import { formatBytes } from '@/utils/format';
import { useSettingsStore } from '@/stores/settings';
import { SelectRow } from '@/ui/SelectRow';
import {
  SettingRow,
  SettingRowShell,
  SettingRows,
  SettingsCard,
} from '@/ui/settings';
import { Text } from '@/ui/Text';
import { useStorageDiagnostics } from './useStorageDiagnostics';
import {
  DOWNLOAD_QUALITIES,
  OFFLINE_LIMITS,
  PARALLEL_DOWNLOADS,
} from './options';

/** Download policy and what lives on this device. */
export function DownloadsSection() {
  const router = useRouter();
  const storage = useStorageDiagnostics();
  const downloadQuality = useSettingsStore((state) => state.downloadQuality);
  const setDownloadQuality = useSettingsStore((state) => state.setDownloadQuality);
  const parallelDownloads = useSettingsStore((state) => state.parallelDownloads);
  const setParallelDownloads = useSettingsStore((state) => state.setParallelDownloads);
  const offlineLimitBytes = useSettingsStore((state) => state.offlineLimitBytes);
  const setOfflineLimit = useSettingsStore((state) => state.setOfflineLimit);

  const downloadQualityHint = DOWNLOAD_QUALITIES.find(
    (item) => item.value === downloadQuality,
  )?.hint;

  const storageLine = storage
    ? `SQLite v${storage.userVersion} · ${formatBytes(storage.databaseBytes)} · ${
        storage.downloads
      } ${storage.downloads === 1 ? 'download' : 'downloads'}${
        storage.lastBackupAt
          ? ` · backup ${new Date(storage.lastBackupAt).toLocaleDateString()}`
          : ''
      }${storage.integrity === 'failed' ? ' · integrity check failed' : ''}`
    : null;

  return (
    <>
      <SettingsCard
        title="Download behaviour"
        description="Quality applies to new downloads; existing files stay as they are."
      >
        <SettingRows>
          <SelectRow
            label="Download quality"
            description={downloadQualityHint}
            value={downloadQuality}
            options={DOWNLOAD_QUALITIES}
            onChange={setDownloadQuality}
            testID="download-quality"
          />
          <SelectRow
            label="Parallel downloads"
            value={parallelDownloads}
            options={PARALLEL_DOWNLOADS}
            onChange={setParallelDownloads}
            testID="parallel-downloads"
          />
          <SelectRow
            label="Local download budget"
            value={offlineLimitBytes}
            options={OFFLINE_LIMITS}
            onChange={setOfflineLimit}
            testID="offline-budget"
          />
        </SettingRows>
        <Text variant="caption" tone="tertiary">
          Use Free up space in Downloads to drop the oldest files; the current queue is kept.
        </Text>
      </SettingsCard>

      <SettingsCard title="On this device">
        <SettingRows>
          <SettingRow
            label="Downloaded files"
            testID="manage-downloads"
            onPress={() => router.push('/(main)/downloads')}
          />
          {storageLine ? (
            <View testID="local-database">
              <SettingRowShell style={styles.storage}>
                <View style={styles.storageText}>
                  <Text variant="callout">Local database</Text>
                  <Text
                    variant="caption"
                    tone={storage?.integrity === 'failed' ? 'danger' : 'tertiary'}
                  >
                    {storageLine}
                  </Text>
                </View>
              </SettingRowShell>
            </View>
          ) : null}
        </SettingRows>
        {Platform.OS === 'android' ? (
          <Text variant="caption" tone="tertiary">
            Long-press shortcuts: “Shuffle library” is always available; pin a playlist to add
            “Shuffle &lt;name&gt;” to the launcher and Samsung Routines.
          </Text>
        ) : null}
      </SettingsCard>
    </>
  );
}

const styles = StyleSheet.create({
  storage: {
    alignItems: 'flex-start',
    paddingVertical: 12,
  },
  storageText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
});
