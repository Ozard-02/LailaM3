import type { ReactNode } from 'react';
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type ScrollViewProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomChromeInset } from '@/hooks/useBottomChromeInset';
import { BackButton } from './BackButton';
import { PageHeading } from './PageHeading';

export interface ScreenProps {
  title?: string;
  subtitle?: string;
  children: ReactNode;
  right?: ReactNode;
  scroll?: boolean;
  contentStyle?: ScrollViewProps['contentContainerStyle'];
  /** Measured width of the padded body, after the sidebar/rail. */
  onBodyLayout?: (event: LayoutChangeEvent) => void;
  /** Cap the padded body; long-form screens use a narrower column. */
  maxWidth?: number;
  /** Accessible label for a back button above the heading, e.g. "Back to settings". */
  back?: string;
}

export function Screen({
  title,
  subtitle,
  children,
  right,
  scroll = true,
  contentStyle,
  onBodyLayout,
  maxWidth = 1480,
  back,
}: ScreenProps) {
  const insets = useSafeAreaInsets();
  const chromeInset = useBottomChromeInset();
  const { width } = useWindowDimensions();
  const compact = width < 600;
  const padding = compact ? 16 : 28;

  const header = (
    <View style={styles.header}>
      {back ? (
        <View style={styles.back}>
          <BackButton label={back} />
        </View>
      ) : null}
      <PageHeading title={title} subtitle={subtitle} right={right} />
    </View>
  );

  const body = (
    <View
      onLayout={onBodyLayout}
      style={[
        styles.body,
        !scroll && styles.bodyFill,
        { paddingHorizontal: padding, paddingTop: insets.top + 18, maxWidth },
      ]}
    >
      {header}
      {children}
    </View>
  );

  if (!scroll) {
    return (
      <View style={[styles.root, { backgroundColor: 'transparent' }]}>
        <View style={{ flex: 1, minHeight: 0 }}>{body}</View>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[
        styles.scrollContent,
        { paddingBottom: chromeInset + 24 },
        contentStyle,
      ]}
      showsVerticalScrollIndicator={false}
    >
      {body}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  body: {
    width: '100%',
    alignSelf: 'center',
    gap: 20,
  },
  header: {
    gap: 10,
  },
  back: {
    alignSelf: 'flex-start',
  },
  bodyFill: {
    flex: 1,
    minHeight: 0,
  },
});
