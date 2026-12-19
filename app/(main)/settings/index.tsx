import { Screen } from '@/components/Screen';
import { SettingsHub } from '@/components/settings/SettingsHub';

/** Narrow-screen Settings hub; wide screens keep this list in the layout. */
export default function SettingsIndexScreen() {
  return (
    <Screen
      title="Settings"
      subtitle="Server, playback and local data."
      maxWidth={720}
    >
      <SettingsHub />
    </Screen>
  );
}
