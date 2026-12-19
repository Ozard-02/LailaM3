import type { StatsPeriod, StatsPeriodKind } from './types';

/**
 * Calendar periods are resolved in the device's local timezone. `year` runs
 * from local January 1 to now; `last30` covers today plus the previous 29
 * calendar days. `all` has no lower bound so the server starts at its first
 * scrobble.
 */
export function resolveStatsPeriod(
  kind: StatsPeriodKind,
  now = new Date(),
): StatsPeriod {
  const to = now.getTime();
  if (kind === 'year') {
    return {
      kind,
      from: new Date(now.getFullYear(), 0, 1).getTime(),
      to,
      label: String(now.getFullYear()),
    };
  }
  if (kind === 'last30') {
    return {
      kind,
      from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29).getTime(),
      to,
      label: 'Last 30 days',
    };
  }
  return { kind, to, label: 'All time' };
}

export function formatEstimatedTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const minutes = Math.round(ms / 60_000);
  return `${minutes} min`;
}
