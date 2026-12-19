import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text, type TextVariant } from '@/ui/Text';

export interface PageHeadingProps {
  title?: string;
  subtitle?: string;
  subtitleVariant?: TextVariant;
  right?: ReactNode;
}

/** Shared page title block used by Screen and by list-backed screens. */
export function PageHeading({
  title,
  subtitle,
  subtitleVariant = 'body',
  right,
}: PageHeadingProps) {
  const { width } = useWindowDimensions();
  const compact = width < 600;
  if (!title && !right) return null;

  const stacked = compact && Boolean(right);
  return (
    <View style={[styles.header, stacked && styles.headerCompact]}>
      <View style={styles.headerText}>
        {title ? (
          <Text variant={compact ? 'largeTitle' : 'display'}>{title}</Text>
        ) : null}
        {subtitle ? (
          <Text variant={subtitleVariant} tone="secondary" style={styles.subtitle}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? (
        <View style={stacked ? styles.rightCompact : styles.right}>{right}</View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 16,
    marginBottom: 4,
  },
  headerCompact: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 12,
  },
  headerText: {
    flex: 1,
    gap: 6,
  },
  subtitle: {
    maxWidth: 680,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rightCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
