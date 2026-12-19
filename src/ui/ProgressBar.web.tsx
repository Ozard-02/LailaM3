import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { useTheme } from '@/theme/ThemeProvider';
import { formatTime } from '@/utils/format';

interface WebProgressBarProps {
  value: number;
  max: number;
  onSeek?: (value: number) => void;
  height?: number;
  showThumb?: boolean;
  label?: string;
  formatValue?: (value: number) => string;
  /** Interpolate changes on the compositor; the native side uses Reanimated. */
  smooth?: boolean;
  /** Changes on seek/track change; the smooth bar snaps instead of sliding. */
  smoothKey?: string;
  /** Pauses interpolation while not playing. */
  smoothPlaying?: boolean;
}

const HIDE_DELAY = 700;
const PILL_WIDTH = 58;
const SMOOTH_MIN_MS = 200;
const SMOOTH_MAX_MS = 1200;
const SMOOTH_DEFAULT_MS = 500;

/**
 * Web implementation uses a real `<input type="range">`. Firefox does not fire
 * the React Native Web Pressable/Gesture Handler mouse and keyboard paths
 * reliably, while a native range gives click, drag, arrows and Home/End for
 * free. The visual track and scrub pill are drawn on top, pointer-events: none.
 */
export function ProgressBar({
  value,
  max,
  onSeek,
  height = 4,
  showThumb = false,
  label,
  formatValue,
  smooth = false,
  smoothKey = '',
  smoothPlaying = true,
}: WebProgressBarProps) {
  const theme = useTheme();
  const [scrub, setScrub] = useState<number | null>(null);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const draggingRef = useRef(false);
  // Last animated sample: measures the real update interval like the native
  // hook does, so 2 Hz local playback and 1 Hz cast polls both move evenly.
  const sampleRef = useRef({ key: smoothKey, ratio: 0, at: 0 });
  const [smoothDuration, setSmoothDuration] = useState(SMOOTH_DEFAULT_MS);
  const [smoothSnap, setSmoothSnap] = useState(false);

  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const displayRatio = scrub ?? ratio;
  const displayValue = Math.round(displayRatio * max);
  const safeMax = Math.max(1, Math.round(max));
  const inputValue = Math.max(0, Math.min(safeMax, displayValue));
  const tooltip = formatValue ? formatValue(displayValue) : formatTime(displayValue);

  // Synchronize before paint so a seek/track snap never animates with the
  // previous sample's duration, and each regular sample uses the elapsed time
  // since the one before it. Refs are only touched inside effects/handlers.
  useLayoutEffect(() => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const sample = sampleRef.current;
    const keyChanged = sample.key !== smoothKey;
    const backwards = (sample.ratio - ratio) * max;
    const forward = (ratio - sample.ratio) * max;
    const jumped =
      sample.at === 0 ||
      keyChanged ||
      !smooth ||
      backwards > 2 ||
      forward > 5;
    if (jumped) {
      sample.key = smoothKey;
      sample.ratio = ratio;
      sample.at = now;
      setSmoothSnap(true);
      return;
    }
    if (ratio !== sample.ratio) {
      const elapsed = now - sample.at;
      setSmoothDuration(
        Math.max(
          SMOOTH_MIN_MS,
          Math.min(SMOOTH_MAX_MS, Math.round(elapsed || SMOOTH_DEFAULT_MS)),
        ),
      );
      sample.ratio = ratio;
      sample.at = now;
    }
    setSmoothSnap(false);
  }, [max, ratio, smooth, smoothKey]);

  useEffect(() => {
    if (scrub === null || interacting) return;
    const timer = setTimeout(() => setScrub(null), HIDE_DELAY);
    return () => clearTimeout(timer);
  }, [scrub, interacting]);

  const commit = useCallback(
    (next: number) => {
      if (!onSeek || max <= 0) return;
      const clamped = Math.max(0, Math.min(max, Math.round(next)));
      setScrub(clamped / max);
      onSeek(clamped);
    },
    [max, onSeek],
  );

  const ratioFromClientX = useCallback(
    (clientX: number) => {
      const rect = barRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return null;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    },
    [],
  );

  const previewFromClientX = useCallback(
    (clientX: number) => {
      const next = ratioFromClientX(clientX);
      if (next === null) return;
      setScrub(next);
    },
    [ratioFromClientX],
  );

  const commitFromClientX = useCallback(
    (clientX: number) => {
      const next = ratioFromClientX(clientX);
      if (next === null) return;
      commit(next * max);
    },
    [commit, max, ratioFromClientX],
  );

  const endDrag = useCallback(
    (clientX?: number) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      // One real seek per gesture. Without this, a pointermove-rate set of
      // `currentTime` writes made scrubbing audibly stutter and flooded the
      // Segue bridge with state reports.
      if (clientX !== undefined) commitFromClientX(clientX);
      setDragging(false);
      setInteracting(false);
    },
    [commitFromClientX],
  );

  // Track the drag on the window, not the input, so Firefox also follows a
  // pointer that leaves the thin bar. The native range is pointer-events:none
  // and only supplies focus/keyboard/accessibility semantics.
  useEffect(() => {
    if (!dragging || typeof window === 'undefined') return;
    const move = (event: PointerEvent) => previewFromClientX(event.clientX);
    const end = (event: PointerEvent) => endDrag(event.clientX);
    const cancel = () => endDrag();
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', cancel);
    };
  }, [dragging, endDrag, previewFromClientX]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!onSeek || max <= 0) return;
    const step = event.shiftKey ? 30 : 5;
    const base = Number(event.currentTarget.value) || displayValue;
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = base - step;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        next = base + step;
        break;
      case 'PageDown':
        next = base - 30;
        break;
      case 'PageUp':
        next = base + 30;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = max;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    commit(next);
  };

  const wrapperHeight = Math.max(height + 12, 20);
  const touchExpand = Math.max(0, Math.ceil((44 - wrapperHeight) / 2));

  const wrapper: CSSProperties = {
    position: 'relative',
    width: '100%',
    height: wrapperHeight,
    display: 'flex',
    alignItems: 'center',
    outline: focused ? `2px solid ${theme.colors.accent}` : 'none',
    outlineOffset: 2,
    borderRadius: 6,
    cursor: onSeek ? 'pointer' : 'default',
    touchAction: 'none',
    userSelect: 'none',
  };

  // Transform-only interpolation (width/left transitions repaint layout every
  // frame) with an interval matched to the engine's real sample cadence.
  const smoothTransition =
    smooth && smoothPlaying && scrub === null && !theme.reduceMotion && !smoothSnap;

  const track: CSSProperties = {
    position: 'absolute',
    left: 0,
    right: 0,
    height,
    borderRadius: height / 2,
    backgroundColor: theme.colors.accentSoft,
    overflow: 'visible',
    pointerEvents: 'none',
  };

  const fill: CSSProperties = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: '100%',
    height,
    borderRadius: height / 2,
    backgroundColor: theme.colors.accent,
    transformOrigin: 'left center',
    transform: `scaleX(${displayRatio})`,
    transition: smoothTransition
      ? `transform ${smoothDuration}ms linear`
      : undefined,
  };

  const showThumbNow = showThumb || hover || focused || scrub !== null;
  const thumbTrack: CSSProperties = {
    position: 'absolute',
    left: 0,
    top: '50%',
    width: '100%',
    height: 0,
    transform: `translateX(${displayRatio * 100}%)`,
    pointerEvents: 'none',
    transition: smoothTransition
      ? `transform ${smoothDuration}ms linear`
      : undefined,
  };
  const thumb: CSSProperties = {
    position: 'absolute',
    left: -6,
    top: -6,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: theme.colors.accent,
    opacity: showThumbNow ? 1 : 0,
    pointerEvents: 'none',
  };

  const tooltipEdge = PILL_WIDTH / 2;
  const tooltipStyle: CSSProperties = {
    position: 'absolute',
    // Keep the 58px pill inside the track at 0% and 100% (the native bar
    // already clamps; web used to hang ~29px beyond either edge).
    left: `clamp(${tooltipEdge}px, ${displayRatio * 100}%, calc(100% - ${tooltipEdge}px))`,
    bottom: height + 14,
    transform: 'translateX(-50%)',
    minWidth: PILL_WIDTH,
    height: 26,
    padding: '2px 8px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.elevated,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: theme.radius.card,
    color: theme.colors.text,
    fontSize: 13,
    lineHeight: '18px',
    pointerEvents: 'none',
    zIndex: 2,
  };

  return (
    <div
      ref={barRef}
      style={wrapper}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPointerDown={(event: React.PointerEvent<HTMLDivElement>) => {
        if (!onSeek) return;
        event.preventDefault();
        inputRef.current?.focus();
        draggingRef.current = true;
        setDragging(true);
        setInteracting(true);
        // Preview only. The release commits one real seek, including a plain
        // click (the wrapper's onPointerUp still fires before the window
        // listener is installed).
        previewFromClientX(event.clientX);
      }}
      onPointerUp={(event: React.PointerEvent<HTMLDivElement>) => endDrag(event.clientX)}
      onPointerCancel={() => endDrag()}
    >
      {onSeek && touchExpand > 0 ? (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: -touchExpand,
            bottom: -touchExpand,
          }}
        />
      ) : null}
      {onSeek ? (
        <input
          ref={inputRef}
          type="range"
          min={0}
          max={safeMax}
          step={1}
          value={inputValue}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={Math.round(max)}
          aria-valuenow={Math.round(scrub !== null ? scrub * max : value)}
          aria-valuetext={tooltip}
          tabIndex={0}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
            commit(Number(event.currentTarget.value))
          }
          onKeyDown={onKeyDown}
          onBlur={() => {
            setFocused(false);
            setInteracting(false);
          }}
          style={
            {
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              margin: 0,
              opacity: 0,
              pointerEvents: 'none',
              zIndex: 1,
            } as CSSProperties
          }
        />
      ) : null}
      <div style={track}>
        <div style={fill} />
      </div>
      <div style={thumbTrack}>
        <div style={thumb} />
      </div>
      {onSeek && scrub !== null ? (
        <div data-testid="seek-preview" style={tooltipStyle}>
          {tooltip}
        </div>
      ) : null}
    </div>
  );
}
