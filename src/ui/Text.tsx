import { forwardRef, type ComponentRef } from 'react';
import { Platform, Text as RNText, type TextProps as RNTextProps } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import type { typography } from '@/theme/tokens';

export type TextVariant = keyof typeof typography;
export type TextTone = 'primary' | 'secondary' | 'tertiary' | 'accent' | 'danger' | 'inverse';

export interface TextProps extends RNTextProps {
  variant?: TextVariant;
  tone?: TextTone;
  numberOfLines?: number;
  /** Override the automatic heading semantics; `null` renders plain text. */
  headingLevel?: 1 | 2 | 3 | null;
}

export const Text = forwardRef<ComponentRef<typeof RNText>, TextProps>(function Text(
  {
    variant = 'body',
    tone = 'primary',
    headingLevel: headingLevelOverride,
    style,
    ...rest
  },
  ref,
) {
  const theme = useTheme();
  const color =
    tone === 'secondary'
      ? theme.colors.textSecondary
      : tone === 'tertiary'
        ? theme.colors.textTertiary
        : tone === 'accent'
          ? theme.colors.accent
          : tone === 'danger'
            ? theme.colors.danger
            : tone === 'inverse'
              ? '#FFFFFF'
              : theme.colors.text;

  const automaticHeadingLevel =
    variant === 'display' || variant === 'largeTitle'
      ? 1
      : variant === 'title'
        ? 2
        : undefined;
  const headingLevel =
    headingLevelOverride === undefined ? automaticHeadingLevel : headingLevelOverride;
  // RN Web maps accessibilityLevel to aria-level; native keeps role=header.
  const webHeading =
    Platform.OS === 'web' && headingLevel !== null && headingLevel !== undefined
      ? ({ accessibilityLevel: headingLevel } as Record<string, number>)
      : null;
  return (
    <RNText
      {...rest}
      {...webHeading}
      ref={ref}
      accessibilityRole={rest.accessibilityRole ?? (headingLevel ? 'header' : undefined)}
      style={[theme.typography[variant], { color }, style]}
    />
  );
});
