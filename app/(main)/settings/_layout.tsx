import { Slot, usePathname } from 'expo-router';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomChromeInset } from '@/hooks/useBottomChromeInset';
import { PageHeading } from '@/components/PageHeading';
import { SettingsDetail } from '@/components/settings/SettingsDetail';
import { SettingsHub } from '@/components/settings/SettingsHub';
import {
  SETTINGS_TWO_PANE_MIN_WIDTH,
  settingsSection,
} from '@/components/settings/sections';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Adaptive Settings shell: wide screens keep the category list beside the
 * detail pane; narrow screens use the child routes as a drill-in stack.
 * The detail wrapper keeps a stable keyed position across both modes so the
 * active section route is not remounted (and does not lose drafts) when the
 * window crosses the two-pane threshold.
 */
export default function SettingsLayout() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const chromeInset = useBottomChromeInset();
  const pathname = usePathname();
  const twoPane = width >= SETTINGS_TWO_PANE_MIN_WIDTH;
  const navWidth = width >= 1200 ? 380 : 320;

  const parts = pathname.split('/').filter(Boolean);
  const raw = parts[0] === 'settings' ? parts[1] : undefined;
  const active = settingsSection(raw);
  const account = settingsSection('account');
  const isIndex = raw === undefined;
  const activeId = active?.id ?? (isIndex ? 'account' : undefined);

  return (
    <View style={styles.root}>
      {twoPane ? (
        <View
          key="nav"
          style={[
            styles.nav,
            {
              width: navWidth,
              borderRightColor: theme.colors.border,
              paddingTop: insets.top + 18,
            },
          ]}
        >
          <ScrollView
            contentContainerStyle={[
              styles.navContent,
              { paddingBottom: chromeInset + 24 },
            ]}
            showsVerticalScrollIndicator={false}
          >
            <PageHeading
              title="Settings"
              subtitle="Server, playback and local data."
            />
            <SettingsHub activeId={activeId} />
          </ScrollView>
        </View>
      ) : null}

      <View key="detail" style={styles.detail}>
        {twoPane && isIndex && account ? (
          <SettingsDetail section={account} />
        ) : (
          <Slot />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: 'row',
  },
  nav: {
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  navContent: {
    paddingHorizontal: 16,
    gap: 16,
  },
  detail: {
    flex: 1,
    minWidth: 0,
  },
});
