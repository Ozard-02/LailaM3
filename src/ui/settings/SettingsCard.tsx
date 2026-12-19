import { createContext, useContext, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Surface } from '@/ui/Surface';
import { Text } from '@/ui/Text';

/**
 * Card titles sit under the detail screen title. Wide screens have an h1
 * (`Settings`) and an h2 (category), so cards are h3; narrow detail screens
 * make the category the h1, so cards step up to h2.
 */
export const SettingsCardHeadingContext = createContext<2 | 3>(3);

export function useSettingsCardHeading(): 2 | 3 {
  return useContext(SettingsCardHeadingContext);
}

export interface SettingsCardProps {
  title?: string;
  description?: string;
  children: ReactNode;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * One grouped settings surface. Padding and rhythm are fixed here so every
 * card on the page lines up.
 */
export function SettingsCard({
  title,
  description,
  children,
  testID,
  style,
}: SettingsCardProps) {
  const headingLevel = useSettingsCardHeading();
  return (
    <Surface bordered testID={testID} style={[styles.card, style]}>
      {title ? (
        <Text variant="headline" headingLevel={headingLevel}>
          {title}
        </Text>
      ) : null}
      {description ? (
        <Text variant="caption" tone="secondary">
          {description}
        </Text>
      ) : null}
      <View style={styles.body}>{children}</View>
    </Surface>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    gap: 12,
  },
  body: {
    gap: 12,
  },
});
