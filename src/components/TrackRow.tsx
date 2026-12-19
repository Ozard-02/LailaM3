import { Check, Download, ListPlus, ListStart, MoreHorizontal, Pause, Play } from '@/ui/icons';
import { useCallback } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { useShallow } from 'zustand/react/shallow';
import type { Track } from '@/core/models';
import { currentTrack } from '@/core/queue/reducer';
import { useOfflineStore } from '@/stores/offline';
import { usePlayerStore } from '@/stores/player';
import { useSettingsStore, type SwipeAction } from '@/stores/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';
import { Artwork } from '@/ui/Artwork';
import { IconButton } from '@/ui/IconButton';
import { PressableScale } from '@/ui/PressableScale';
import { Text } from '@/ui/Text';
import { formatTime } from '@/utils/format';
import { selectFeedback } from '@/utils/haptics';
import { useSwipeRow } from './useSwipeRow';

export interface TrackRowProps {
  track: Track;
  index?: number;
  showArtwork?: boolean;
  onPlay: () => void;
  /** Opens the per-track menu; the row also triggers it on long press. */
  onMore?: () => void;
  /** Long-press entry into multi-select; replaces the menu long-press. */
  onSelect?: () => void;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelected?: () => void;
}

export function TrackRow({
  track,
  index,
  showArtwork = true,
  onPlay,
  onMore,
  onSelect,
  selectionMode = false,
  selected = false,
  onToggleSelected,
}: TrackRowProps) {
  const theme = useTheme();
  const { isCurrent, isPlaying } = usePlayerStore(
    useShallow((state) => {
      const currentId = currentTrack(state.queueState)?.id;
      return {
        isCurrent: currentId === track.id,
        isPlaying: currentId === track.id && state.status === 'playing',
      };
    }),
  );
  const toggle = usePlayerStore((state) => state.toggle);
  const addToQueue = usePlayerStore((state) => state.addToQueue);
  const downloadTracks = useOfflineStore((state) => state.downloadTracks);
  const swipeLeftAction = useSettingsStore((state) => state.swipeLeftAction);
  const swipeRightAction = useSettingsStore((state) => state.swipeRightAction);

  const triggerAction = useCallback(
    (action: SwipeAction) => {
      if (action === 'none') return;
      selectFeedback();
      if (action === 'playNext') addToQueue([track], 'next');
      else if (action === 'addToQueue') addToQueue([track], 'end');
      else if (action === 'download' && Platform.OS !== 'web') downloadTracks([track]);
    },
    [addToQueue, downloadTracks, track],
  );

  const swipeRight = useCallback(
    () => triggerAction(swipeRightAction),
    [swipeRightAction, triggerAction],
  );
  const swipeLeft = useCallback(
    () => triggerAction(swipeLeftAction),
    [swipeLeftAction, triggerAction],
  );

  const { gesture, contentStyle, leftOpacity, rightOpacity, consumeSwipePress } = useSwipeRow({
    leftEnabled: !selectionMode && swipeRightAction !== 'none',
    rightEnabled: !selectionMode && swipeLeftAction !== 'none',
    onLeft: swipeRight,
    onRight: swipeLeft,
  });

  // Filled swipe actions need pairs that clear WCAG AA in both themes:
  // accentSolid + white (>= 5:1), warning + dark ink (>= 5.8:1). Using the
  // bright accent/warning tokens with white text fails (3.8:1 and 1.4:1).
  const leftConfig =
    swipeRightAction === 'playNext'
      ? { label: 'Add to next', icon: ListStart, color: theme.colors.accentSolid, ink: '#FFFFFF' }
      : swipeRightAction === 'addToQueue'
        ? { label: 'Queue', icon: ListPlus, color: theme.colors.accentSolid, ink: '#FFFFFF' }
        : swipeRightAction === 'download'
          ? { label: 'Download', icon: Download, color: theme.colors.warning, ink: '#111113' }
          : null;

  const rightConfig =
    swipeLeftAction === 'playNext'
      ? { label: 'Add to next', icon: ListStart, color: theme.colors.accentSolid, ink: '#FFFFFF' }
      : swipeLeftAction === 'addToQueue'
        ? { label: 'Queue', icon: ListPlus, color: theme.colors.accentSolid, ink: '#FFFFFF' }
        : swipeLeftAction === 'download'
          ? { label: 'Download', icon: Download, color: theme.colors.warning, ink: '#111113' }
          : null;

  return (
    <GestureDetector gesture={gesture}>
      <View style={[styles.swipeContainer, { borderRadius: theme.radius.card }]}>
        {leftConfig ? (
          <Animated.View
            style={[
              styles.action,
              styles.actionLeft,
              { backgroundColor: leftConfig.color },
              leftOpacity,
            ]}
          >
            <leftConfig.icon size={18} color={leftConfig.ink} />
            <Text
              variant="caption"
              style={[styles.actionLabel, { color: leftConfig.ink }]}
            >
              {leftConfig.label}
            </Text>
          </Animated.View>
        ) : null}
        {rightConfig ? (
          <Animated.View
            style={[
              styles.action,
              styles.actionRight,
              { backgroundColor: rightConfig.color },
              rightOpacity,
            ]}
          >
            <Text
              variant="caption"
              style={[styles.actionLabel, { color: rightConfig.ink }]}
            >
              {rightConfig.label}
            </Text>
            <rightConfig.icon size={18} color={rightConfig.ink} />
          </Animated.View>
        ) : null}

        <Animated.View
          style={[
            {
              backgroundColor: isCurrent ? theme.colors.accentSoft : theme.colors.background,
              borderRadius: theme.radius.card,
            },
            contentStyle,
          ]}
        >
          <View style={styles.row}>
            <PressableScale
              accessibilityRole={selectionMode ? 'checkbox' : 'button'}
              accessibilityLabel={
                selectionMode
                  ? `${selected ? 'Deselect' : 'Select'} ${track.title}`
                  : `${isPlaying ? 'Pause' : 'Play'} ${track.title} by ${track.artist ?? 'unknown artist'}`
              }
              accessibilityState={selectionMode ? { checked: selected } : undefined}
              aria-checked={selectionMode ? selected : undefined}
              accessibilityActions={[
                ...(onMore ? [{ name: 'more', label: 'More options' }] : []),
                ...(onSelect ? [{ name: 'select', label: 'Select' }] : []),
              ]}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'more') onMore?.();
                if (event.nativeEvent.actionName === 'select') onSelect?.();
              }}
              onPress={() => {
                if (consumeSwipePress()) return;
                if (selectionMode) {
                  onToggleSelected?.();
                  return;
                }
                if (isCurrent) void toggle();
                else onPlay();
              }}
              onLongPress={() => {
                if (selectionMode) {
                  selectFeedback();
                  onToggleSelected?.();
                  return;
                }
                if (onSelect) {
                  selectFeedback();
                  onSelect();
                  return;
                }
                if (onMore) {
                  selectFeedback();
                  onMore();
                }
              }}
              delayLongPress={220}
              haptic={false}
              containerStyle={styles.main}
              style={styles.mainInner}
            >
            {selectionMode ? (
              <View
                style={[
                  styles.check,
                  {
                    borderColor: selected ? theme.colors.accent : theme.colors.border,
                    backgroundColor: selected ? theme.colors.accent : 'transparent',
                  },
                ]}
              >
                {selected ? <Check size={13} color={theme.colors.background} /> : null}
              </View>
            ) : typeof index === 'number' ? (
              <View style={styles.index}>
                {isPlaying ? (
                  <View style={styles.bars}>
                    <View style={[styles.bar, { backgroundColor: theme.colors.accent, height: 10 }]} />
                    <View style={[styles.bar, { backgroundColor: theme.colors.accent, height: 16 }]} />
                    <View style={[styles.bar, { backgroundColor: theme.colors.accent, height: 6 }]} />
                  </View>
                ) : (
                  <Text variant="caption" tone={isCurrent ? 'accent' : 'tertiary'}>
                    {index + 1}
                  </Text>
                )}
              </View>
            ) : null}

            {showArtwork ? (
              <Artwork
                coverArt={track.coverArt}
                size={42}
                radius={theme.radius.artwork}
              />
            ) : null}

            <View style={styles.text}>
              <Text
                variant="callout"
                numberOfLines={1}
                tone={isCurrent ? 'accent' : 'primary'}
                style={styles.title}
              >
                {track.title}
              </Text>
              <Text variant="caption" tone="secondary" numberOfLines={1}>
                {[track.artist, track.album].filter(Boolean).join(' — ') || 'Unknown'}
                {track.suffix ? ` · ${track.suffix.toUpperCase()}` : ''}
              </Text>
            </View>

            <Text variant="caption" tone="tertiary" style={styles.duration}>
              {formatTime(track.duration)}
            </Text>

              <View style={styles.playState}>
                {isPlaying ? (
                  <Pause size={15} color={theme.colors.accent} fill={theme.colors.accent} />
                ) : (
                  <Play
                    size={15}
                    color={theme.colors.textTertiary}
                    fill={theme.colors.textTertiary}
                  />
                )}
              </View>
            </PressableScale>
            {onMore ? (
              <IconButton
                label={`More options for ${track.title}`}
                size={34}
                onPress={onMore}
              >
                <MoreHorizontal size={18} color={theme.colors.textTertiary} />
              </IconButton>
            ) : null}
          </View>
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  swipeContainer: {
    overflow: 'hidden',
    marginBottom: 2,
  },
  action: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  actionLeft: {
    left: 0,
    right: 0,
    justifyContent: 'flex-start',
  },
  actionRight: {
    left: 0,
    right: 0,
    justifyContent: 'flex-end',
  },
  actionLabel: {
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 58,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  main: {
    flex: 1,
    minWidth: 0,
  },
  mainInner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  index: {
    width: 26,
    alignItems: 'center',
  },
  check: {
    width: 20,
    height: 20,
    marginHorizontal: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    height: 16,
  },
  bar: {
    width: 2,
    borderRadius: 1,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontWeight: '600',
  },
  duration: {
    width: 42,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  playState: {
    width: 22,
    alignItems: 'center',
  },
});
