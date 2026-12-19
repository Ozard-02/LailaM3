import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { ChevronRight } from '@/ui/icons';
import { PressableScale } from '@/ui/PressableScale';
import { SettingRows, SettingsCard } from '@/ui/settings';
import { Text } from '@/ui/Text';
import { useWindowDimensions, StyleSheet, View } from 'react-native';
import { ACCENT_PRESETS } from '@/theme/palette';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { hostOf } from './format';
import {
  CHROME_SHAPES,
  DOWNLOAD_QUALITIES,
  labelOf,
  OFFLINE_LIMITS,
  STREAM_QUALITIES,
  SWIPE_ACTIONS,
  THEME_PREFERENCES,
} from './options';
import {
  SETTINGS_SECTIONS,
  SETTINGS_TWO_PANE_MIN_WIDTH,
  settingsSection,
  type SettingsSectionId,
  type SettingsSectionMeta,
} from './sections';

function useSettingsSummaries(): Record<SettingsSectionId, string> {
  const theme = useTheme();
  const server = useAuthStore((state) => state.server);
  const quality = useSettingsStore((state) => state.quality);
  const continueWithRadio = useSettingsStore((state) => state.continueWithRadio);
  const downloadQuality = useSettingsStore((state) => state.downloadQuality);
  const parallelDownloads = useSettingsStore((state) => state.parallelDownloads);
  const offlineLimitBytes = useSettingsStore((state) => state.offlineLimitBytes);
  const themePreference = useSettingsStore((state) => state.themePreference);
  const chromeRadius = useSettingsStore((state) => state.chromeRadius);
  const accentColor = useSettingsStore((state) => state.accentColor);
  const swipeLeftAction = useSettingsStore((state) => state.swipeLeftAction);
  const swipeRightAction = useSettingsStore((state) => state.swipeRightAction);
  const version = Constants.expoConfig?.version ?? '0.1.0';

  const accentLabel = accentColor
    ? (ACCENT_PRESETS.find((preset) => preset.value === accentColor)?.name ?? 'Custom')
    : 'Artwork';

  return {
    account: server
      ? `${hostOf(server.url)}${server.username ? ` · ${server.username}` : ''}`
      : 'Not connected',
    playback: `${labelOf(STREAM_QUALITIES, quality)} · radio ${continueWithRadio ? 'on' : 'off'}`,
    downloads: `${labelOf(DOWNLOAD_QUALITIES, downloadQuality)} · ${parallelDownloads} parallel · ${labelOf(OFFLINE_LIMITS, offlineLimitBytes)}`,
    appearance: `${labelOf(THEME_PREFERENCES, themePreference)} · ${labelOf(CHROME_SHAPES, chromeRadius)} · ${accentLabel}${theme.performanceMode ? ' · Performance' : ''}`,
    gestures: `${labelOf(SWIPE_ACTIONS, swipeLeftAction)} / ${labelOf(SWIPE_ACTIONS, swipeRightAction)}`,
    about: `Laila ${version}`,
  };
}

function HubRow({
  section,
  summary,
  active,
  onPress,
}: {
  section: SettingsSectionMeta;
  summary: string;
  active: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const Icon = section.icon;
  return (
    <PressableScale
      testID={`settings-hub-row-${section.id}`}
      accessibilityRole="button"
      accessibilityLabel={section.title}
      accessibilityValue={{ text: summary }}
      accessibilityState={{ selected: active }}
      onPress={onPress}
    >
      <View style={styles.row}>
        <View
          style={[
            styles.iconTile,
            {
              backgroundColor: active ? theme.colors.accentSolid : theme.colors.accentSoft,
            },
          ]}
        >
          <Icon size={18} color={active ? '#FFFFFF' : theme.colors.accent} />
        </View>
        <View style={styles.text}>
          <Text
            variant="callout"
            tone={active ? 'accent' : 'primary'}
            numberOfLines={2}
            style={styles.title}
          >
            {section.title}
          </Text>
          <Text variant="caption" tone="secondary" numberOfLines={2}>
            {summary}
          </Text>
        </View>
        <ChevronRight size={16} color={theme.colors.textTertiary} />
      </View>
    </PressableScale>
  );
}

/**
 * The Settings hub: one short category list. On wide screens it also acts as
 * the left pane; on phones it is the first Settings screen.
 */
export function SettingsHub({ activeId }: { activeId?: SettingsSectionId }) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const twoPane = width >= SETTINGS_TWO_PANE_MIN_WIDTH;
  const summaries = useSettingsSummaries();
  const account = settingsSection('account')!;
  const preferences = SETTINGS_SECTIONS.filter((section) =>
    ['playback', 'downloads', 'appearance', 'gestures'].includes(section.id),
  );
  const more = SETTINGS_SECTIONS.filter((section) => section.id === 'about');

  const open = (section: SettingsSectionMeta) => {
    const href = `/(main)/settings/${section.id}`;
    if (twoPane) router.replace(href);
    else router.push(href);
  };

  const renderRow = (section: SettingsSectionMeta) => (
    <HubRow
      key={section.id}
      section={section}
      summary={summaries[section.id]}
      active={activeId === section.id}
      onPress={() => open(section)}
    />
  );

  return (
    <View style={styles.groups} testID="settings-hub">
      <SettingsCard>
        <SettingRows>{renderRow(account)}</SettingRows>
      </SettingsCard>
      <SettingsCard>
        <SettingRows>{preferences.map(renderRow)}</SettingRows>
      </SettingsCard>
      <SettingsCard>
        <SettingRows>{more.map(renderRow)}</SettingRows>
      </SettingsCard>
    </View>
  );
}

const styles = StyleSheet.create({
  groups: {
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 8,
  },
  iconTile: {
    width: 34,
    height: 34,
    borderRadius: radius.artwork,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontWeight: '600',
  },
});
