import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';

export interface ToggleProps {
  value: boolean;
  disabled?: boolean;
}

/** Thumb travel inside the 46x28 track (46 - 2 border - 6 padding - 20 thumb). */
const TRAVEL = 18;

/**
 * Visual switch used inside `SwitchRow`. The row owns the accessibility role,
 * label and checked state; this track is hidden from assistive tech.
 */
export function Toggle({ value, disabled = false }: ToggleProps) {
  const theme = useTheme();
  const offset = useSharedValue(value ? TRAVEL : 0);

  useEffect(() => {
    offset.set(
      withTiming(value ? TRAVEL : 0, { duration: theme.reduceMotion ? 0 : 180 }),
    );
  }, [offset, theme.reduceMotion, value]);

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }],
  }));

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.track,
        {
          backgroundColor: value ? theme.colors.accentSolid : theme.colors.elevated2,
          borderColor: value ? theme.colors.accentSolid : theme.colors.border,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <Animated.View
        style={[
          styles.thumb,
          { backgroundColor: value ? '#FFFFFF' : theme.colors.textSecondary },
          thumbStyle,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: 46,
    height: 28,
    borderRadius: radius.pill,
    borderWidth: 1,
    padding: 3,
    justifyContent: 'center',
  },
  thumb: {
    width: 20,
    height: 20,
    borderRadius: radius.pill,
  },
});
