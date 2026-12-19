/**
 * Standard cover sizes. Rounding to buckets keeps rotated/resized cards on the
 * same URL instead of refetching a new rendition for every fractional width
 * change. Normal mode targets 2x density; performance mode targets 1x.
 */
const COVER_BUCKETS = [64, 96, 128, 192, 256, 384, 512, 768, 900, 1280] as const;

export function coverRequestSize(size: number, performanceMode: boolean): number {
  if (!(size > 0)) return 1;
  // Performance mode deliberately asks for the exact laid-out 1x size: no
  // larger rendition is decoded than the slot displays. Normal mode keeps the
  // 2x request and rounds it to the bucket ladder above so small layout
  // changes (rotation, column jitter) reuse the loaded rendition.
  if (performanceMode) return Math.max(1, Math.round(size));
  const desired = Math.round(size * 2);
  for (const bucket of COVER_BUCKETS) {
    if (desired <= bucket) return bucket;
  }
  return COVER_BUCKETS[COVER_BUCKETS.length - 1]!;
}
