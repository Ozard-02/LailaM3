import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text';

export interface SectionHeaderProps {
  title: string;
  right?: ReactNode;
  /** Small leading glyph; pass a themed icon, not a bare shape. */
  icon?: ReactNode;
  description?: string;
}

/**
 * Section title shared by Home and Settings. The title is the `title` variant,
 * which maps to a level-2 heading, so every screen keeps one h1 and real h2s.
 */
export function SectionHeader({ title, right, icon, description }: SectionHeaderProps) {
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        {icon}
        <Text variant="title" numberOfLines={2} style={styles.title}>
          {title}
        </Text>
        {right}
      </View>
      {description ? (
        <Text variant="caption" tone="secondary" style={styles.description}>
          {description}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 4,
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    flex: 1,
  },
  description: {
    maxWidth: 680,
  },
});
