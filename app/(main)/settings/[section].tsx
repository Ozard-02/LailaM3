import { Redirect, useLocalSearchParams } from 'expo-router';
import { SettingsDetail } from '@/components/settings/SettingsDetail';
import { settingsSection } from '@/components/settings/sections';

export default function SettingsSectionScreen() {
  const params = useLocalSearchParams<{ section?: string | string[] }>();
  const raw = Array.isArray(params.section) ? params.section[0] : params.section;
  const section = settingsSection(raw);
  if (!section) return <Redirect href="/(main)/settings" />;
  return <SettingsDetail section={section} />;
}
