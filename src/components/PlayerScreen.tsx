import { useFocusEffect, usePathname, useRouter } from 'expo-router';
import {
  Cast,
  ChevronDown,
  ChevronUp,
  Disc3,
  Heart,
  ListMusic,
  ListPlus,
  ListStart,
  MoreHorizontal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  User,
} from '@/ui/icons';
import { useQueryClient } from '@tanstack/react-query';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Track } from '@/core/models';
import { FAVOURITES_COLLECTION } from '@/core/offline';
import { star } from '@/core/subsonic/client';
import { buildCoverUrl } from '@/core/subsonic/params';
import { QueuePanel } from '@/components/QueuePanel';
import { queryKeys } from '@/core/queryKeys';
import { useAuthStore } from '@/stores/auth';
import { useCurrentTrack, usePlayerStore } from '@/stores/player';
import { isOfflineNow, useEffectiveOffline, useOfflineStore } from '@/stores/offline';
import { useSettingsStore } from '@/stores/settings';
import { useUIStore } from '@/stores/ui';
import { paletteCoverUrl } from '@/theme/palette';
import { useTheme } from '@/theme/ThemeProvider';
import { motion, radius } from '@/theme/tokens';
import { AddToPlaylistSheet } from '@/components/AddToPlaylistSheet';
import { MarqueeText } from '@/components/MarqueeText';
import { PlaybackProgress } from '@/components/PlaybackProgress';
import { PlayerBackdrop } from '@/components/PlayerBackdrop';
import { ActionSheet, type ActionSheetItem } from '@/ui/ActionSheet';
import { Artwork } from '@/ui/Artwork';
import { EmptyState } from '@/ui/EmptyState';
import { IconButton } from '@/ui/IconButton';
import { PressableScale } from '@/ui/PressableScale';
import { Text } from '@/ui/Text';
import { useTrashAction } from '@/hooks/useTrashAction';
import { useCoverSwipe } from './useCoverSwipe';


const QUEUE_SPRING = motion.sheetSpring;

export interface SharedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SharedPart = 'art' | 'title' | 'play';

export const PlayerScreen = memo(function PlayerScreen({
  onClose,
  onOpenLibrary,
  active = true,
  hideShared = false,
  reducedEffects = false,
  onSharedRect,
  onQueueOpenChange,
  queueProgress,
  settled = false,
}: {
  onClose: () => void;
  onOpenLibrary?: (href: string) => void;
  active?: boolean;
  hideShared?: boolean;
  reducedEffects?: boolean;
  onSharedRect?: (part: SharedPart, rect: SharedRect) => void;
  onQueueOpenChange?: (open: boolean) => void;
  /** 0 = queue sheet down, 1 = up. Shared with PlayerSheet's overlay. */
  queueProgress?: SharedValue<number>;
  /** The player morph has reached its rest position. */
  settled?: boolean;
}) {
  const theme = useTheme();
  const reduceMotion = theme.reduceMotion;
  const performanceMode = theme.performanceMode;
  const router = useRouter();
  const pathname = usePathname();
  const overlayRoute =
    pathname === '/devices' || pathname === '/lyrics' || pathname === '/queue';
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width >= 900;
  const landscape = width > height;
  const split = wide || (landscape && width >= 500);
  // Near-square / very short windows (Z Flip cover display ~360x400dp) and
  // short landscape windows cannot fit the tall stacked player. Compact modes
  // keep the transport visible and move Queue into the top bar.
  const shortStacked = !split && height < 540;
  const shortLandscape = split && !wide && height < 520;
  const compactPlayer = shortStacked || shortLandscape;
  const track = useCurrentTrack();
  const server = useAuthStore((state) => state.server);
  const offline = useEffectiveOffline();
  const status = usePlayerStore((state) => state.status);
  const repeat = usePlayerStore((state) => state.queueState.repeat);
  const shuffle = usePlayerStore((state) => state.queueState.shuffle);
  const queueIndex = usePlayerStore((state) => state.queueState.index);
  const toggle = usePlayerStore((state) => state.toggle);
  const next = usePlayerStore((state) => state.next);
  const previous = usePlayerStore((state) => state.previous);
  const addToQueue = usePlayerStore((state) => state.addToQueue);
  const cycleRepeat = usePlayerStore((state) => state.cycleRepeat);
  const toggleShuffle = usePlayerStore((state) => state.toggleShuffle);
  const castTarget = usePlayerStore((state) => state.castTarget);
  const showCodec = useSettingsStore((state) => state.showCodecBadge);
  const trash = useTrashAction();
  const [moreOpen, setMoreOpen] = useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [queueTouched, setQueueTouched] = useState(false);
  const [queueWarm, setQueueWarm] = useState(false);
  const [paletteGrace, setPaletteGrace] = useState<{ cover?: string; over: boolean }>({
    over: false,
  });
  const sheetHeight = Math.max(320, height - insets.top - 16);

  // Hold the old backdrop until the palette for this cover is applied, so the
  // blurred image and the bottom gradient swap in the same frame.
  const paletteUrl =
    track?.coverArt && server ? paletteCoverUrl(server, track.coverArt) : undefined;
  const paletteMatches = !track?.coverArt || theme.artworkUrl === paletteUrl;
  const paletteGraceOver = paletteGrace.over && paletteGrace.cover === track?.coverArt;
  const setArtworkFromUrl = theme.setArtworkFromUrl;
  const resetArtwork = theme.resetArtwork;
  const setPlayerPaletteOpen = useUIStore((state) => state.setPlayerPaletteOpen);
  // Tell the theme that a player surface is showing the palette. In the sheet
  // this mirrors `playerOpen`; on the standalone `/player` route it is the
  // only signal, so performance mode can still tint the opened player.
  useEffect(() => {
    // Only performance mode needs this signal; in normal mode the palette is
    // global and writing the store on every open/close would be wasted work.
    if (!performanceMode || !active) return undefined;
    setPlayerPaletteOpen(true);
    return () => setPlayerPaletteOpen(false);
  }, [active, performanceMode, setPlayerPaletteOpen]);
  useEffect(() => {
    // Another screen (album/artist) may own the palette while the player is
    // parked. Re-assert the playing track's palette when it opens.
    if (!active) return;
    if (paletteUrl) setArtworkFromUrl(paletteUrl);
    // A track without a cover must not keep the previous track's palette.
    else resetArtwork();
  }, [active, paletteUrl, resetArtwork, setArtworkFromUrl]);
  useEffect(() => {
    // Performance mode only tints the open player. Park the palette with it so
    // the next open never flashes the previous track's colours.
    if (!performanceMode || active) return;
    resetArtwork();
  }, [active, performanceMode, resetArtwork]);
  // Normal mode keeps the pre-performance-mode timer lifecycle: it only
  // re-arms when the cover changes. Performance mode skips it while parked,
  // where the backdrop is not rendered at all.
  const paletteTimerActive = performanceMode ? active : true;
  useEffect(() => {
    if (!paletteTimerActive) return;
    const cover = track?.coverArt;
    if (!cover) return;
    // Safety net for a slow or failed extraction: never freeze the backdrop.
    const timer = setTimeout(() => setPaletteGrace({ cover, over: true }), 1200);
    return () => clearTimeout(timer);
  }, [paletteTimerActive, track?.coverArt]);

  const ownQueueProgress = useSharedValue(0);
  const queueP = queueProgress ?? ownQueueProgress;
  const artSize = split
    ? Math.max(
        96,
        Math.min(
          shortLandscape ? height * 0.52 : height * 0.6,
          wide ? 440 : width * 0.34,
        ),
      )
    : shortStacked
      ? Math.max(
          72,
          Math.min(
            width - 48,
            148,
            height - (insets.top + 58) - insets.bottom - 12 - 172 - 10,
          ),
        )
      : Math.min(width - 56, 420, height * 0.42);
  // Hide the cover exactly at the screen edge; full viewport width overshoots
  // by hundreds of pixels on tablets and wide windows.
  const coverTravel = Math.max(1, (width + artSize) / 2);
  const { gesture: coverGesture, swipeX: coverX, swiped: coverSwiped } = useCoverSwipe({
    distance: coverTravel,
    coverSize: artSize,
    enabled: !hideShared,
  });
  const artRef = useRef<React.ComponentRef<typeof View>>(null);
  const titleRef = useRef<React.ComponentRef<typeof View>>(null);
  const playRef = useRef<React.ComponentRef<typeof View>>(null);
  const queueSheetRef = useRef<React.ComponentRef<typeof View>>(null);

  const reportRect = useCallback(
    (part: SharedPart, ref: React.RefObject<React.ComponentRef<typeof View> | null>) => {
      ref.current?.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) onSharedRect?.(part, { x, y, width, height });
      });
    },
    [onSharedRect],
  );
  // onLayout reports size changes, not position-only moves (notably on web:
  // stack→split keeps the 72px play wrapper's size while moving it across the
  // screen). Re-measure every shared element after any layout change so the
  // morph overlay follows the real player and the overview is never stale.
  useEffect(() => {
    const measureAll = () => {
      reportRect('art', artRef);
      reportRect('title', titleRef);
      reportRect('play', playRef);
    };
    measureAll();
    const raf = requestAnimationFrame(measureAll);
    return () => cancelAnimationFrame(raf);
  }, [
    height,
    insets.bottom,
    insets.top,
    reportRect,
    shortLandscape,
    shortStacked,
    split,
    track?.coverArt,
    track?.id,
    width,
  ]);
  // Closing the player resets the queue sheet so the next open starts clean.
  const close = useCallback(() => {
    setQueueOpen(false);
    setQueueTouched(false);
    queueP.set(0);
    onClose();
  }, [onClose, queueP]);
  const openLyrics = useCallback(() => {
    if (coverSwiped) return;
    // Lyrics sits on top of the player. Keep the player open underneath so
    // closing lyrics returns to the maximized player instead of the mini bar.
    router.push('/lyrics');
  }, [coverSwiped, router]);
  const openLibrary = useCallback(
    (href: string) => {
      setQueueOpen(false);
      setQueueTouched(false);
      queueP.set(0);
      if (onOpenLibrary) onOpenLibrary(href);
      else router.push(href as never);
    },
    [onOpenLibrary, queueP, router],
  );

  useEffect(() => {
    onQueueOpenChange?.(queueOpen);
  }, [onQueueOpenChange, queueOpen]);

  // Closing via F, Escape or an empty queue bypasses PlayerScreen's own close
  // callbacks. Reset the React booleans during render (the same pattern the
  // modal uses for its mounted flag) and park the shared value in an effect.
  if (!active && queueOpen) setQueueOpen(false);
  if (!active && queueTouched) setQueueTouched(false);
  useEffect(() => {
    if (!active) queueP.set(0);
  }, [active, queueP]);

  // Pre-mount the queue panel once the morph has landed, while it is still
  // translated below the screen. The list mount and the first alignment then
  // happen off-screen, so opening the queue is only the sheet spring. The short
  // delay keeps that work out of the final morph frames; an earlier tap still
  // mounts the panel immediately through `queueTouched`.
  useEffect(() => {
    if (!active || !settled || queueWarm) return;
    const timer = setTimeout(() => setQueueWarm(true), 150);
    return () => clearTimeout(timer);
  }, [active, queueWarm, settled]);

  // Drop the warm queue panel after the parked commit has painted, not inside
  // the React commit that ends the closing spring. Reopening before the timer
  // cancels the cleanup and keeps the panel warm.
  useEffect(() => {
    if (active || !queueWarm) return undefined;
    const timer = setTimeout(() => setQueueWarm(false), 500);
    return () => clearTimeout(timer);
  }, [active, queueWarm]);

  // A closed queue sheet is translated off-screen but stays mounted. On web it
  // must also leave the tab order, or its rows become invisible tab stops.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = queueSheetRef.current as unknown as HTMLElement | null;
    if (!node) return;
    if (queueOpen) node.removeAttribute('inert');
    else node.setAttribute('inert', '');
  }, [queueOpen, queueTouched, queueWarm]);

  const focusQueueControl = useCallback((selector: string) => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(`[data-testid="player-sheet"] ${selector}`)
        ?.focus();
    });
  }, []);

  // Button and swipe use the same spring; swipes hand over finger velocity.
  const openQueueSheet = useCallback(() => {
    setQueueOpen(true);
    queueP.set(reduceMotion ? 1 : withSpring(1, QUEUE_SPRING));
    // Focus after the first spring frames; focusing while the sheet is still
    // at its resting position can paint one frame on top of the artwork.
    setTimeout(() => focusQueueControl('[aria-label="Close queue"]'), 120);
  }, [focusQueueControl, queueP, reduceMotion]);

  const closeQueueSheet = useCallback(() => {
    setQueueOpen(false);
    queueP.set(reduceMotion ? 0 : withSpring(0, QUEUE_SPRING));
    if (active) focusQueueControl('[aria-label="Open queue"]');
  }, [active, focusQueueControl, queueP, reduceMotion]);

  // Web Escape closes the More/queue sheets first, then the player itself.
  // A child React Native Web modal (Add to playlist) owns Escape through its
  // own onRequestClose; closing the player at the same time is wrong.
  useEffect(() => {
    if (!active || overlayRoute || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const childDialog = document.querySelector(
        '[role="dialog"][aria-modal="true"]:not([data-testid="player-sheet"])',
      );
      if (childDialog) return;
      event.preventDefault();
      if (moreOpen) {
        setMoreOpen(false);
      } else if (queueOpen) {
        closeQueueSheet();
      } else {
        close();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, overlayRoute, close, closeQueueSheet, moreOpen, queueOpen]);

  // Android back gesture / hardware back closes the queue sheet instead of
  // popping the player route (which used to look like the player minimised).
  useFocusEffect(
    useCallback(() => {
      if (!queueOpen || overlayRoute || Platform.OS !== 'android') return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        closeQueueSheet();
        return true;
      });
      return () => subscription.remove();
    }, [closeQueueSheet, overlayRoute, queueOpen]),
  );

  // With no sheet open, Android back closes the player overlay/route.
  useFocusEffect(
    useCallback(() => {
      if (!active || overlayRoute || Platform.OS !== 'android' || queueOpen || moreOpen) {
        return undefined;
      }
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        close();
        return true;
      });
      return () => subscription.remove();
    }, [active, overlayRoute, close, moreOpen, queueOpen]),
  );

  const sheetDragGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-6, 6])
        .onUpdate((event) => {
          queueP.set(1 - Math.max(0, Math.min(sheetHeight, event.translationY)) / sheetHeight);
        })
        .onEnd((event) => {
          const shouldClose = queueP.get() < 0.78 || event.velocityY > 650;
          runOnJS(setQueueOpen)(!shouldClose);
          queueP.set(
            reduceMotion
              ? shouldClose
                ? 0
                : 1
              : withSpring(shouldClose ? 0 : 1, {
                  ...QUEUE_SPRING,
                  velocity: -event.velocityY / sheetHeight,
                }),
          );
        }),
    [queueP, reduceMotion, sheetHeight],
  );

  const queueGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-8, 8])
        .onBegin(() => {
          // Touch-down on the handle: mount the panel before the sheet moves.
          runOnJS(setQueueTouched)(true);
        })
        .onUpdate((event) => {
          queueP.set(Math.max(0, Math.min(1, -event.translationY / sheetHeight)));
        })
        .onEnd((event) => {
          const shouldOpen = queueP.get() > 0.28 || event.velocityY < -600;
          runOnJS(setQueueOpen)(shouldOpen);
          queueP.set(
            reduceMotion
              ? shouldOpen
                ? 1
                : 0
              : withSpring(shouldOpen ? 1 : 0, {
                  ...QUEUE_SPRING,
                  velocity: -event.velocityY / sheetHeight,
                }),
          );
        }),
    [queueP, reduceMotion, sheetHeight],
  );

  // With the morph overlay in charge, the real shared elements stay mounted
  // (image decoded, layout measured) and only become visible while the queue
  // sheet is up, in the same frame the overlay hides.
  const coverStyle = useAnimatedStyle(() => ({
    opacity: hideShared ? (queueP.get() > 0.001 ? 1 : 0) : 1,
    transform: [{ translateX: coverX.get() }],
  }));
  const sharedStyle = useAnimatedStyle(() => ({
    opacity: hideShared ? (queueP.get() > 0.001 ? 1 : 0) : 1,
  }));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - queueP.get()) * sheetHeight }],
  }));

  if (!track) {
    return (
      <View style={[styles.empty, { backgroundColor: theme.colors.background }]}>
        <EmptyState title="Nothing playing" message="Pick an album or a track to start." />
        <IconButton label="Close player" size={44} variant="soft" onPress={close}>
          <ChevronDown size={22} color={theme.colors.text} />
        </IconButton>
      </View>
    );
  }

  const isPlaying = status === 'playing';
  const shuffleSize = shortStacked ? 40 : 42;
  const previousSize = shortStacked ? 42 : 46;
  const playSize = shortStacked ? 60 : 72;
  const nextSize = shortStacked ? 42 : 46;
  const repeatSize = shortStacked ? 40 : 42;
  const playIconSize = shortStacked ? 26 : 30;
  // The backdrop is only visible when the sheet is up; in performance mode it
  // is not rendered at all, so the 900 px URL is not even built.
  const coverUrl =
    !performanceMode && track.coverArt && server
      ? buildCoverUrl(server, track.coverArt, 900)
      : undefined;
  const codec = [track.suffix?.toUpperCase(), track.bitRate ? `${track.bitRate} kbps` : null]
    .filter(Boolean)
    .join(' · ');
  const moreItems: ActionSheetItem[] = [
    {
      label: 'Add to next',
      icon: <ListStart size={18} color={theme.colors.textSecondary} />,
      onPress: () => {
        addToQueue([track], 'next');
        setMoreOpen(false);
      },
    },
    {
      label: 'Add to queue',
      icon: <ListPlus size={18} color={theme.colors.textSecondary} />,
      onPress: () => {
        addToQueue([track], 'end');
        setMoreOpen(false);
      },
    },
    ...(offline
      ? []
      : [
          {
            label: 'Add to playlist',
            icon: <ListMusic size={18} color={theme.colors.textSecondary} />,
            onPress: () => {
              setMoreOpen(false);
              setPlaylistOpen(true);
            },
          },
        ]),
    ...(track.albumId
      ? [
          {
            label: 'Open album',
            icon: <Disc3 size={18} color={theme.colors.textSecondary} />,
            onPress: () => {
              setMoreOpen(false);
              openLibrary(`/(main)/album/${track.albumId}`);
            },
          },
        ]
      : []),
    ...(track.artistId
      ? [
          {
            label: 'Open artist',
            icon: <User size={18} color={theme.colors.textSecondary} />,
            onPress: () => {
              setMoreOpen(false);
              openLibrary(`/(main)/artist/${track.artistId}`);
            },
          },
        ]
      : []),
    {
      label: 'Move to Trash',
      icon: <Trash2 size={18} color={theme.colors.danger} />,
      onPress: () => {
        setMoreOpen(false);
        void trash(queueIndex);
      },
    },
  ];

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      {!reducedEffects && (!performanceMode || active) ? (
        <PlayerBackdrop
          uri={coverUrl}
          color={theme.colors.background}
          ready={paletteMatches || paletteGraceOver}
          visible={active}
          reduceMotion={theme.reduceMotion}
        />
      ) : null}

      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <IconButton label="Close player" size={42} variant="soft" onPress={close}>
          <ChevronDown size={22} color={theme.colors.text} />
        </IconButton>
        {shortStacked ? null : (
          <View style={styles.topMeta}>
            <Text variant="label" tone="tertiary">
              Now playing
            </Text>
            {castTarget ? (
              <Text variant="caption" tone="accent" numberOfLines={1} style={styles.castLabel}>
                Casting to {castTarget.name}
              </Text>
            ) : showCodec && codec ? (
              <Text variant="caption" tone="tertiary">
                {codec}
              </Text>
            ) : null}
          </View>
        )}
        <View style={styles.topActions}>
          <FavouriteButton key={track.id} track={track} />
          {compactPlayer ? (
            <IconButton
              label="Open queue"
              size={42}
              variant="soft"
              onPress={openQueueSheet}
            >
              <ListMusic size={19} color={theme.colors.text} />
            </IconButton>
          ) : null}
          <IconButton label="Devices" size={42} variant="soft" onPress={() => openLibrary('/devices')}>
            <Cast size={19} color={theme.colors.text} />
          </IconButton>
          <IconButton label="More options" size={42} variant="soft" onPress={() => setMoreOpen(true)}>
            <MoreHorizontal size={20} color={theme.colors.text} />
          </IconButton>
        </View>
      </View>

      <View
        style={[
          styles.content,
          split && styles.contentWide,
          split && !wide && styles.contentLandscape,
          shortLandscape && styles.contentLandscapeShort,
          shortStacked && styles.contentShortStacked,
          {
            paddingBottom: split
              ? insets.bottom + (shortLandscape ? 16 : 36)
              : insets.bottom + (shortStacked ? 10 : 64),
          },
        ]}
      >
        <GestureDetector gesture={coverGesture}>
          <Animated.View style={[styles.artWrap, split && styles.artWrapWide, coverStyle]}>
            <View
              ref={artRef}
              testID="player-artwork"
              collapsable={false}
              onLayout={() => reportRect('art', artRef)}
              aria-hidden={hideShared}
              accessibilityElementsHidden={hideShared}
              importantForAccessibility={hideShared ? 'no-hide-descendants' : 'auto'}
            >
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Album cover: tap for lyrics, swipe left or right for previous or next"
                onPress={openLyrics}
                haptic={false}
                // The morph overlay is the visible cover while `hideShared`;
                // this hidden copy must not take taps in the exposed gap.
                disabled={hideShared && !queueOpen}
                focusable={!hideShared || queueOpen}
                scaleTo={1}
              >
                {performanceMode && !active ? (
                  // Parked: keep the measured box but do not decode a cover
                  // that is fully hidden. The morph overlay owns the visible
                  // artwork until the queue opens.
                  <View style={{ width: artSize, height: artSize }} />
                ) : (
                  <Artwork
                    key={track.coverArt ?? track.id}
                    coverArt={track.coverArt}
                    size={artSize}
                    radius={theme.radius.artwork}
                  />
                )}
              </PressableScale>
            </View>
          </Animated.View>
        </GestureDetector>

        <View
          style={[
            styles.info,
            split && styles.infoWide,
            shortLandscape && styles.infoShortLandscape,
            shortStacked && styles.infoShortStacked,
          ]}
        >
          <View style={[styles.titleBlock, compactPlayer && styles.titleBlockShort]}>
            <Animated.View
              ref={titleRef}
              collapsable={false}
              onLayout={() => reportRect('title', titleRef)}
              style={sharedStyle}
              aria-hidden={hideShared}
            >
              <MarqueeText variant={wide ? 'display' : 'title'} paused={hideShared && !queueOpen}>
                {track.title}
              </MarqueeText>
            </Animated.View>
            <Text variant="body" tone="secondary" numberOfLines={1}>
              {track.artist ?? 'Unknown artist'}
            </Text>
            {track.album && !compactPlayer ? (
              <Text variant="caption" tone="tertiary" numberOfLines={1}>
                {track.album}
              </Text>
            ) : null}
          </View>

          <View style={styles.progressBlock}>
            {performanceMode && !active ? null : (
              <PlaybackProgress label="Playback position" height={5} showThumb showTimes />
            )}
          </View>

          <View style={styles.controls}>
            <IconButton
              label="Shuffle"
              size={shuffleSize}
              selected={shuffle}
              onPress={toggleShuffle}
            >
              <Shuffle
                size={shortStacked ? 17 : 18}
                color={shuffle ? theme.colors.accent : theme.colors.textSecondary}
              />
            </IconButton>
            <IconButton label="Previous track" size={previousSize} onPress={() => void previous()}>
              <SkipBack
                size={shortStacked ? 21 : 24}
                color={theme.colors.text}
                fill={theme.colors.text}
              />
            </IconButton>
            <Animated.View
              ref={playRef}
              collapsable={false}
              onLayout={() => reportRect('play', playRef)}
              style={sharedStyle}
              aria-hidden={hideShared}
              accessibilityElementsHidden={hideShared}
              importantForAccessibility={hideShared ? 'no-hide-descendants' : 'auto'}
            >
              <IconButton
                label={isPlaying ? 'Pause' : 'Play'}
                size={playSize}
                variant="soft"
                focusable={!hideShared || queueOpen}
                onPress={() => void toggle()}
              >
                {isPlaying ? (
                  <Pause
                    size={playIconSize}
                    color={theme.colors.text}
                    fill={theme.colors.text}
                  />
                ) : (
                  <Play
                    size={playIconSize}
                    color={theme.colors.text}
                    fill={theme.colors.text}
                  />
                )}
              </IconButton>
            </Animated.View>
            <IconButton label="Next track" size={nextSize} onPress={() => void next()}>
              <SkipForward
                size={shortStacked ? 21 : 24}
                color={theme.colors.text}
                fill={theme.colors.text}
              />
            </IconButton>
            <IconButton
              label="Repeat mode"
              size={repeatSize}
              selected={repeat !== 'off'}
              onPress={cycleRepeat}
            >
              {repeat === 'one' ? (
                <Repeat1 size={shortStacked ? 17 : 18} color={theme.colors.accent} />
              ) : (
                <Repeat
                  size={shortStacked ? 17 : 18}
                  color={repeat === 'all' ? theme.colors.accent : theme.colors.textSecondary}
                />
              )}
            </IconButton>
          </View>

        </View>
      </View>

      {/* Pre-mounted off-screen after the morph settles, so the first open is
          only the sheet spring. An early tap mounts it through `queueTouched`;
          once mounted it stays warm until the player closes. */}
      {queueOpen || queueTouched || queueWarm ? (
        <Animated.View
          ref={queueSheetRef}
          testID="queue-sheet"
          pointerEvents={queueOpen ? 'auto' : 'none'}
          aria-hidden={!queueOpen}
          accessibilityElementsHidden={!queueOpen}
          importantForAccessibility={queueOpen ? 'auto' : 'no-hide-descendants'}
          style={[
            styles.queueSheet,
            {
              height: sheetHeight,
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.border,
            },
            sheetStyle,
          ]}
        >
          <GestureDetector gesture={sheetDragGesture}>
            <View style={styles.sheetGrabberWrap}>
              <View style={[styles.sheetGrabber, { backgroundColor: theme.colors.textTertiary }]} />
            </View>
          </GestureDetector>
          <QueuePanel onClose={closeQueueSheet} topPadding={4} open={queueOpen} />
        </Animated.View>
      ) : null}

      {compactPlayer ? null : (
        <GestureDetector gesture={queueGesture}>
          <Animated.View style={[styles.queueHandleWrap, { bottom: insets.bottom + 8 }]}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Open queue"
              onPress={openQueueSheet}
              haptic={false}
              hitSlop={5}
            >
              <View
                style={[
                  styles.queueHandle,
                  {
                    backgroundColor: theme.colors.elevated,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <ChevronUp size={15} color={theme.colors.textSecondary} />
                <Text variant="caption" tone="secondary">
                  Queue
                </Text>
              </View>
            </PressableScale>
          </Animated.View>
        </GestureDetector>
      )}

      <ActionSheet
        visible={moreOpen}
        title={track.title}
        items={moreItems}
        onClose={() => setMoreOpen(false)}
      />
      {playlistOpen ? (
        <AddToPlaylistSheet tracks={[track]} onClose={() => setPlaylistOpen(false)} />
      ) : null}
    </View>
  );
});

function FavouriteButton({ track }: { track: Track }) {
  const theme = useTheme();
  const server = useAuthStore((state) => state.server);
  const queryClient = useQueryClient();
  const [favourite, setFavourite] = useState(Boolean(track.starred));

  const toggle = async () => {
    if (!server) return;
    const next = !favourite;
    setFavourite(next);
    try {
      await star(server, track.id, { remove: !next });
      await queryClient.invalidateQueries({ queryKey: queryKeys.starred(server) });
      const offline = useOfflineStore.getState();
      if (offline.hasCollection(FAVOURITES_COLLECTION.id)) {
        if (next && !isOfflineNow()) {
          offline.downloadTracks([track], FAVOURITES_COLLECTION, { append: true });
        } else if (!next) {
          await offline.removeCollectionTrack(FAVOURITES_COLLECTION.id, track.id);
        }
      }
    } catch {
      setFavourite(!next);
    }
  };

  return (
    <IconButton
      label={favourite ? 'Remove from favourites' : 'Add to favourites'}
      size={42}
      selected={favourite}
      onPress={() => void toggle()}
    >
      <Heart
        size={19}
        color={favourite ? theme.colors.accent : theme.colors.text}
        fill={favourite ? theme.colors.accent : 'transparent'}
      />
    </IconButton>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  topMeta: {
    alignItems: 'center',
    gap: 2,
    maxWidth: 220,
  },
  castLabel: {
    maxWidth: 220,
    textAlign: 'center',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  queueSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderWidth: 1,
    overflow: 'hidden',
  },
  sheetGrabberWrap: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 4,
  },
  sheetGrabber: {
    width: 44,
    height: 4,
    borderRadius: 2,
    opacity: 0.7,
  },
  queueHandleWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 10,
  },
  queueHandle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 10,
    gap: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contentWide: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 64,
    paddingHorizontal: 64,
  },
  contentLandscape: {
    gap: 28,
    paddingHorizontal: 32,
    paddingTop: 0,
  },
  contentLandscapeShort: {
    gap: 20,
    paddingHorizontal: 20,
  },
  contentShortStacked: {
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 2,
  },
  artWrap: {
    alignItems: 'center',
  },
  artWrapWide: {},
  info: {
    width: '100%',
    maxWidth: 460,
    gap: 18,
  },
  infoWide: {
    flex: 1,
    maxWidth: 520,
  },
  infoShortLandscape: {
    gap: 12,
  },
  infoShortStacked: {
    maxWidth: 420,
    gap: 8,
  },
  titleBlock: {
    gap: 4,
  },
  titleBlockShort: {
    gap: 2,
  },
  progressBlock: {
    gap: 2,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
});
