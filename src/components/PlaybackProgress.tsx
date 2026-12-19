import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { resolveDuration } from '@/core/audio/duration';
import { currentTrack as selectCurrentTrack } from '@/core/queue/reducer';
import { useElapsedSecond } from '@/hooks/useElapsedSecond';
import { useSmoothRatio } from '@/hooks/useSmoothRatio';
import { usePlayerStore } from '@/stores/player';
import { useTheme } from '@/theme/ThemeProvider';
import { ProgressBar } from '@/ui/ProgressBar';
import { Text } from '@/ui/Text';
import { formatTime } from '@/utils/format';

export interface PlaybackProgressProps {
  label?: string;
  height?: number;
  showThumb?: boolean;
  showTimes?: boolean;
  /** `inline` puts current time and duration on the sides (desktop bar). */
  layout?: 'inline' | 'stacked';
}

/**
 * Small isolated subscriber: only this node re-renders on the 2 Hz position
 * updates, not the full player or the mini-player shell.
 */
export function PlaybackProgress({
  label = 'Playback position',
  height = 4,
  showThumb = false,
  showTimes = false,
  layout = 'stacked',
}: PlaybackProgressProps) {
  const position = usePlayerStore((state) => state.position);
  const duration = usePlayerStore((state) =>
    resolveDuration(state.duration, selectCurrentTrack(state.queueState)?.duration),
  );
  const status = usePlayerStore((state) => state.status);
  const seekRevision = usePlayerStore((state) => state.seekRevision);
  const trackId = usePlayerStore(
    (state) => selectCurrentTrack(state.queueState)?.id ?? '',
  );
  const seek = usePlayerStore((state) => state.seek);
  const playing = status === 'playing';
  const resetKey = `${trackId}:${seekRevision}`;
  const elapsed = useElapsedSecond(position, playing, showTimes, resetKey);
  const onSeek = useCallback((value: number) => void seek(value), [seek]);

  const bar = (
    <ProgressBar
      label={label}
      value={position}
      max={duration}
      height={height}
      showThumb={showThumb}
      onSeek={onSeek}
      smooth
      smoothKey={resetKey}
      smoothPlaying={playing}
    />
  );

  if (!showTimes) return bar;

  if (layout === 'inline') {
    return (
      <View style={styles.row}>
        <Text testID="elapsed-time" variant="caption" tone="tertiary" style={styles.time}>
          {formatTime(elapsed)}
        </Text>
        <View style={styles.grow}>{bar}</View>
        <Text testID="duration-time" variant="caption" tone="tertiary" style={styles.time}>
          {formatTime(duration)}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.stack}>
      {bar}
      <View style={styles.times}>
        <Text testID="elapsed-time" variant="caption" tone="tertiary">
          {formatTime(elapsed)}
        </Text>
        <Text testID="remaining-time" variant="caption" tone="tertiary">
          -{formatTime(Math.max(0, duration - elapsed))}
        </Text>
      </View>
    </View>
  );
}

/** Non-interactive line used at the bottom of the compact pill. */
export function CompactPlaybackProgress({ paused = false }: { paused?: boolean }) {
  const theme = useTheme();
  const position = usePlayerStore((state) => state.position);
  const duration = usePlayerStore((state) =>
    resolveDuration(state.duration, selectCurrentTrack(state.queueState)?.duration),
  );
  const status = usePlayerStore((state) => state.status);
  const seekRevision = usePlayerStore((state) => state.seekRevision);
  const trackId = usePlayerStore(
    (state) => selectCurrentTrack(state.queueState)?.id ?? '',
  );
  const ratio = duration > 0 ? Math.max(0, Math.min(1, position / duration)) : 0;
  const progress = useSmoothRatio({
    ratio,
    max: duration,
    resetKey: `${trackId}:${seekRevision}`,
    // The full player covers this line while open/closing; stop its UI-thread
    // interpolation during the morph so only the sheet animation runs.
    playing: status === 'playing' && !theme.reduceMotion && !paused,
  });
  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: Math.max(0, Math.min(1, progress.value)) }],
  }));

  return (
    <View
      testID="compact-playback-progress"
      style={[styles.compactTrack, { backgroundColor: theme.colors.accentSoft }]}
    >
      <Animated.View
        style={[
          styles.compactFill,
          { backgroundColor: theme.colors.accent, transformOrigin: 'left' },
          fillStyle,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stack: {
    gap: 2,
  },
  grow: {
    flex: 1,
  },
  time: {
    width: 38,
    textAlign: 'center',
  },
  times: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  compactTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
    borderRadius: 1,
    overflow: 'hidden',
  },
  compactFill: {
    width: '100%',
    height: 2,
    borderRadius: 1,
  },
});
