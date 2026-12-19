import { useEffect, useRef, useState } from 'react';
import { nextWholeSecondDelay } from '@/core/audio/progress';

function wholeSecond(position: number): number {
  return Number.isFinite(position) ? Math.max(0, Math.floor(position)) : 0;
}

/**
 * Displayed elapsed whole seconds, aligned to the audio position instead of
 * the engine sample cadence. The timeout only advances the label; the next
 * engine update re-anchors it, so pausing, seeking and track changes cannot
 * leave it running.
 */
export function useElapsedSecond(
  position: number,
  playing: boolean,
  enabled = true,
  resetKey = '',
): number {
  const [second, setSecond] = useState(() => wholeSecond(position));
  const lastKey = useRef(resetKey);
  const lastPosition = useRef(position);

  useEffect(() => {
    if (!enabled) return;
    const whole = wholeSecond(position);
    const keyChanged = resetKey !== lastKey.current;
    // A real rewind (seek/repeat) may lower the label; a sub-second stale
    // sample must not make the timer flicker back one second.
    const rewound = position < lastPosition.current - 0.5;
    lastKey.current = resetKey;
    lastPosition.current = position;

    // Keep the resync asynchronous: a synchronous setState in an effect would
    // cascade renders on every 2 Hz engine sample.
    const sync = setTimeout(() => {
      setSecond((current) => {
        if (!playing || keyChanged || rewound) return whole;
        return Math.max(current, whole);
      });
    }, 0);
    if (!playing) return () => clearTimeout(sync);
    const tick = setTimeout(() => setSecond(whole + 1), nextWholeSecondDelay(position));
    return () => {
      clearTimeout(sync);
      clearTimeout(tick);
    };
  }, [enabled, playing, position, resetKey]);

  return second;
}
