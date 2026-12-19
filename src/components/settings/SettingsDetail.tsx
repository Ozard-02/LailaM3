import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomChromeInset } from '@/hooks/useBottomChromeInset';
import { BackButton } from '@/components/BackButton';
import { PageHeading } from '@/components/PageHeading';
import { SettingsCardHeadingContext } from '@/ui/settings';
import { Text } from '@/ui/Text';
import { AccountSection } from './AccountSection';
import { AppearanceSection } from './AppearanceSection';
import { AboutSection } from './AboutSection';
import { DownloadsSection } from './DownloadsSection';
import { GesturesSection } from './GesturesSection';
import { PlaybackSection } from './PlaybackSection';
import {
  SETTINGS_TWO_PANE_MIN_WIDTH,
  type SettingsSectionId,
  type SettingsSectionMeta,
} from './sections';

function SettingsDetailContent({ id }: { id: SettingsSectionId }) {
  switch (id) {
    case 'account':
      return <AccountSection />;
    case 'playback':
      return <PlaybackSection />;
    case 'downloads':
      return <DownloadsSection />;
    case 'appearance':
      return <AppearanceSection />;
    case 'gestures':
      return <GesturesSection />;
    case 'about':
      return <AboutSection />;
  }
}

/**
 * One category screen. Narrow widths render a drill-in header with a back
 * button; wide screens render the category heading inside the detail pane.
 * Both modes share one ScrollView/body subtree on purpose: crossing the
 * two-pane threshold must not unmount section components and lose drafts,
 * scroll position or open select sheets.
 */
export function SettingsDetail({ section }: { section: SettingsSectionMeta }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const chromeInset = useBottomChromeInset();
  const twoPane = width >= SETTINGS_TWO_PANE_MIN_WIDTH;
  const compact = width < 600;
  const padding = compact ? 16 : 28;

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[
        styles.scrollContent,
        { paddingBottom: chromeInset + (twoPane ? 28 : 24) },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View
        testID="settings-detail"
        style={[
          styles.body,
          {
            paddingHorizontal: padding,
            paddingTop: insets.top + 18,
            gap: twoPane ? 16 : 20,
            // Wide detail keeps a 720px content column plus its outer gutter;
            // narrow screens match Screen's 720px padded body.
            maxWidth: twoPane ? 720 + padding * 2 : 720,
          },
        ]}
      >
        {twoPane ? (
          <View style={styles.wideHeader}>
            <Text variant="title">{section.title}</Text>
            <Text variant="caption" tone="secondary">
              {section.description}
            </Text>
          </View>
        ) : (
          <View style={styles.header}>
            <View style={styles.back}>
              <BackButton label="Back to settings" />
            </View>
            <PageHeading title={section.title} subtitle={section.description} />
          </View>
        )}
        <SettingsCardHeadingContext.Provider value={twoPane ? 3 : 2}>
          <View style={styles.cards}>
            <SettingsDetailContent id={section.id} />
          </View>
        </SettingsCardHeadingContext.Provider>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  body: {
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    gap: 10,
  },
  back: {
    alignSelf: 'flex-start',
  },
  wideHeader: {
    gap: 4,
  },
  cards: {
    gap: 12,
  },
});
