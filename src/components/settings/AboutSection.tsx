import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useUIStore } from '@/stores/ui';
import { SettingRow, SettingRows, SettingsCard } from '@/ui/settings';

/** Version and the secondary entry points. */
export function AboutSection() {
  const router = useRouter();
  const setShortcutsOpen = useUIStore((state) => state.setShortcutsOpen);
  const version = Constants.expoConfig?.version ?? '0.1.0';

  return (
    <SettingsCard>
      <SettingRows>
        <SettingRow label="Version" value={version} />
        <SettingRow label="Keyboard shortcuts" onPress={() => setShortcutsOpen(true)} />
        {process.env.NODE_ENV !== 'production' ? (
          <SettingRow
            label="Component gallery"
            onPress={() => router.push('/gallery' as never)}
          />
        ) : null}
      </SettingRows>
    </SettingsCard>
  );
}
