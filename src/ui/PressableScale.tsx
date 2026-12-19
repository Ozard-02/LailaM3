import { useCallback, useEffect, type PropsWithChildren } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useTheme } from '@/theme/ThemeProvider';
import { tapFeedback } from '@/utils/haptics';

export interface PressableScaleProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  /** Layout applied to the outer Pressable (flex, width, height). */
  containerStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
  haptic?: boolean;
}

function hitSlopEdges(hitSlop: PressableProps['hitSlop']) {
  if (hitSlop == null) return null;
  if (typeof hitSlop === 'number') {
    const value = Math.max(0, hitSlop);
    return { top: value, bottom: value, left: value, right: value };
  }
  return {
    top: Math.max(0, hitSlop.top ?? 0),
    bottom: Math.max(0, hitSlop.bottom ?? 0),
    left: Math.max(0, hitSlop.left ?? 0),
    right: Math.max(0, hitSlop.right ?? 0),
  };
}

export function PressableScale({
  children,
  style,
  containerStyle,
  scaleTo,
  haptic = true,
  onPressIn,
  onPressOut,
  onPress,
  ...rest
}: PropsWithChildren<PressableScaleProps>) {
  const theme = useTheme();
  const scale = useSharedValue(1);
  const target = scaleTo ?? theme.motion.pressScale;
  const slop = hitSlopEdges(rest.hitSlop);
  const hasWebSlop =
    Platform.OS === 'web' &&
    slop !== null &&
    (slop.top > 0 || slop.bottom > 0 || slop.left > 0 || slop.right > 0);

  useEffect(() => {
    if (theme.reduceMotion) scale.set(1);
  }, [scale, theme.reduceMotion]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handleIn = useCallback<NonNullable<PressableProps['onPressIn']>>(
    (event) => {
      scale.set(theme.reduceMotion ? 1 : withSpring(target, theme.motion.snappySpring));
      onPressIn?.(event);
    },
    [onPressIn, scale, target, theme.motion.snappySpring, theme.reduceMotion],
  );

  const handleOut = useCallback<NonNullable<PressableProps['onPressOut']>>(
    (event) => {
      scale.set(theme.reduceMotion ? 1 : withSpring(1, theme.motion.snappySpring));
      onPressOut?.(event);
    },
    [onPressOut, scale, theme.motion.snappySpring, theme.reduceMotion],
  );

  const handlePress = useCallback<NonNullable<PressableProps['onPress']>>(
    (event) => {
      if (haptic) tapFeedback();
      onPress?.(event);
    },
    [haptic, onPress],
  );

  return (
    <Pressable
      {...rest}
      style={containerStyle}
      onPressIn={handleIn}
      onPressOut={handleOut}
      onPress={handlePress}
    >
      {hasWebSlop && slop ? (
        // React Native Web's Pressable ignores hitSlop. An invisible child
        // extending past the visual box restores the 44px pointer target while
        // clicks still bubble to the Pressable.
        <View
          pointerEvents="auto"
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.hitSlop,
            {
              top: -slop.top,
              bottom: -slop.bottom,
              left: -slop.left,
              right: -slop.right,
            },
          ]}
        />
      ) : null}
      <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hitSlop: {
    position: 'absolute',
  },
});
