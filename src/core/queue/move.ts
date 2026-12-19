import type { Track } from '../models';

/**
 * Move one queue item to a new position without touching the rest of the
 * queue. Returns null for a no-op or an out-of-range move so callers can skip
 * a redundant reorder write.
 */
export function moveTrack(
  queue: readonly Track[],
  from: number,
  to: number,
): Track[] | null {
  if (from === to) return null;
  if (from < 0 || to < 0 || from >= queue.length || to >= queue.length) return null;

  const next = [...queue];
  const [item] = next.splice(from, 1);
  if (!item) return null;
  next.splice(to, 0, item);
  return next;
}
