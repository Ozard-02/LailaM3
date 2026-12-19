import type { ReactNode } from 'react';
import { StyleSheet, type ViewProps } from 'react-native';
import { PressableScale } from './PressableScale';
import { useTheme } from '@/theme/ThemeProvider';

export interface IconButtonProps {
  children: ReactNode;
  onPress?: () => void;
  label: string;
  size?: number;
  variant?: 'plain' | 'soft';
  disabled?: boolean;
  selected?: boolean;
  /** Keep hidden duplicate controls out of the web tab order. */
  focusable?: boolean;
  accessibilityHint?: string;
  accessibilityActions?: ViewProps['accessibilityActions'];
  onAccessibilityAction?: ViewProps['onAccessibilityAction'];
}

export function IconButton({
  children,
  onPress,
  label,
  size = 40,
  variant = 'plain',
  disabled = false,
  selected = false,
  focusable = true,
  accessibilityHint,
  accessibilityActions,
  onAccessibilityAction,
}: IconButtonProps) {
  const theme = useTheme();
  const soft = variant === 'soft';
  // Keep the visual circle at its designed size but guarantee a 44px target:
  // native uses hitSlop; PressableScale expands the web pointer box as well.
  const hitSlop = size < 44 ? Math.ceil((44 - size) / 2) : undefined;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      accessibilityHint={accessibilityHint}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      disabled={disabled}
      focusable={focusable}
      hitSlop={hitSlop}
      onPress={onPress}
      style={[
        styles.base,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: selected
            ? theme.colors.accentSoft
            : soft
              ? theme.colors.elevated2
              : 'transparent',
          borderWidth: selected || soft ? 1 : 0,
          borderColor: selected
            ? theme.colors.accent
            : soft
              ? theme.colors.border
              : 'transparent',
          opacity: disabled ? 0.4 : 1,
        },
      ]}
    >
      {children}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
