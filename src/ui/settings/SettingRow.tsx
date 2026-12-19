import type { ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type AccessibilityState,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { ChevronDown, ChevronRight } from '@/ui/icons';
import { PressableScale } from '@/ui/PressableScale';
import { Text, type TextTone } from '@/ui/Text';

export type SettingRowKind = 'info' | 'nav' | 'command' | 'select';

export interface SettingRowProps {
  label: string;
  /** Second line, for a fact that needs one more line of context. */
  description?: string;
  value?: string;
  valueTone?: TextTone;
  /**
   * info: label + value, no affordance.
   * nav: chevron-right, opens another screen.
   * command: accent value, runs an action in place.
   * select: chevron-down, opens an option sheet.
   */
  kind?: SettingRowKind;
  onPress?: () => void;
  disabled?: boolean;
  expanded?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityState?: AccessibilityState;
  trailing?: ReactNode;
}

/** Label and optional second line shared by every row kind. */
export function SettingRowText({
  label,
  description,
}: {
  label: string;
  description?: string;
}) {
  return (
    <View style={styles.text}>
      <Text variant="callout" numberOfLines={2}>
        {label}
      </Text>
      {description ? (
        <Text variant="caption" tone="tertiary" numberOfLines={2}>
          {description}
        </Text>
      ) : null}
    </View>
  );
}

/** 52px row chrome shared by `SettingRow`, `SwitchRow` and `SelectRow`. */
export function SettingRowShell({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.row, style]}>{children}</View>;
}

/**
 * One settings row. Layout, height and typography live here; the row kinds are
 * explicit instead of being inferred from whether a chevron exists.
 */
export function SettingRow({
  label,
  description,
  value,
  valueTone,
  kind,
  onPress,
  disabled = false,
  expanded,
  testID,
  accessibilityLabel,
  accessibilityHint,
  accessibilityState,
  trailing,
}: SettingRowProps) {
  const theme = useTheme();
  const resolvedKind = kind ?? (onPress ? 'nav' : 'info');
  const resolvedTone = valueTone ?? (resolvedKind === 'command' ? 'accent' : 'secondary');
  const content = (
    <SettingRowShell style={{ opacity: disabled ? 0.55 : 1 }}>
      <SettingRowText label={label} description={description} />
      {value ? (
        <Text
          variant="caption"
          tone={resolvedTone}
          numberOfLines={1}
          style={styles.value}
        >
          {value}
        </Text>
      ) : null}
      {trailing}
      {resolvedKind === 'nav' ? (
        <ChevronRight size={16} color={theme.colors.textTertiary} />
      ) : resolvedKind === 'select' ? (
        <ChevronDown size={16} color={theme.colors.textTertiary} />
      ) : null}
    </SettingRowShell>
  );

  if (!onPress) return content;

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityValue={value ? { text: value } : undefined}
      accessibilityState={{
        ...accessibilityState,
        expanded,
        disabled,
      }}
      aria-expanded={expanded}
      disabled={disabled}
      testID={testID}
      onPress={onPress}
    >
      {content}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  value: {
    flexShrink: 1,
    textAlign: 'right',
  },
});
