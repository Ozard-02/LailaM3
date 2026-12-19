import { useEffect, useRef } from 'react';
import {
  Easing,
  cancelAnimation,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

const SMOOTH_MIN_MS = 200;
const SMOOTH_MAX_MS = 1200;
const SMOOTH_DEFAULT_MS = 500;

/**
 * UI-thread interpolation for playback progress. The engine reports position at
 * ~2 Hz; animating between samples keeps the bar moving evenly instead of
 * jumping. The duration follows the measured update interval, so a 1 Hz cast
 * poll and a 2 Hz local player both advance at the right speed.
 *
 * Real jumps (seek/track change/repeat/background return) snap. Small backwards
 * blips hold their position until the next real sample catches up, so the bar
 * never visibly rewinds.
 */
export function useSmoothRatio({
  ratio,
  max,
  resetKey,
  playing,
}: {
  ratio: number;
  max: number;
  resetKey: string;
  playing: boolean;
}): SharedValue<number> {
  const progress = useSharedValue(ratio);
  const lastKey = useRef(resetKey);
  const lastRatio = useRef(ratio);
  const lastUpdateAt = useRef(0);

  useEffect(() => {
    const now = Date.now();
    const elapsed = lastUpdateAt.current > 0 ? now - lastUpdateAt.current : SMOOTH_DEFAULT_MS;
    lastUpdateAt.current = now;

    const keyChanged = resetKey !== lastKey.current;
    const backwardsSeconds = (lastRatio.current - ratio) * max;
    const forwardSeconds = (ratio - lastRatio.current) * max;
    lastKey.current = resetKey;
    lastRatio.current = ratio;

    if (!playing || keyChanged || backwardsSeconds > 2 || forwardSeconds > 5) {
      progress.value = ratio;
      return;
    }
    if (backwardsSeconds > 0) {
      cancelAnimation(progress);
      return;
    }

    progress.value = withTiming(ratio, {
      duration: Math.max(SMOOTH_MIN_MS, Math.min(SMOOTH_MAX_MS, elapsed)),
      easing: Easing.linear,
    });
  }, [max, playing, progress, ratio, resetKey]);

  return progress;
}
