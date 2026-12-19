/**
 * Milliseconds until the next whole playback second.
 *
 * The engine reports positions at ~2 Hz. Showing `Math.floor(position)` directly
 * makes the label change whenever a sample happens to cross a second boundary,
 * which can be early or late by up to one sample interval. Scheduling the next
 * label change at the boundary keeps the displayed second linear.
 */
export function nextWholeSecondDelay(position: number | undefined): number {
  if (typeof position !== 'number' || !Number.isFinite(position)) return 1000;
  const clamped = Math.max(0, position);
  const fraction = clamped - Math.floor(clamped);
  return Math.max(0, (1 - fraction) * 1000);
}
