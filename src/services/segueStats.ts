import type { PreciseStatsSession } from '@/core/stats/precise';
import type { SegueStatsCursor } from '@/core/segue/types';
import { segueClient } from '@/stores/segue';

const PAGE_SIZE = 1000;
const MAX_SESSIONS = 50_000;

export class PreciseStatsUnavailableError extends Error {
  constructor() {
    super('Precise listening stats need a connected Segue hub.');
    this.name = 'PreciseStatsUnavailableError';
  }
}

export interface PreciseStatsQuery {
  from?: number;
  to: number;
}

/**
 * Read every precise session in a period from the connected Segue hub. The
 * hub pages by `(startedAt, id)`, so a long history cannot produce one huge
 * frame. A missing connection is not a page failure: scrobble history still
 * works without the hub.
 */
export async function loadPreciseSessions(
  period: PreciseStatsQuery,
  options: { signal?: AbortSignal; maxSessions?: number } = {},
): Promise<PreciseStatsSession[]> {
  const client = segueClient();
  if (!client?.connected) throw new PreciseStatsUnavailableError();

  const limit = options.maxSessions ?? MAX_SESSIONS;
  const sessions = new Map<string, PreciseStatsSession>();
  let after: SegueStatsCursor | undefined;

  for (;;) {
    if (options.signal?.aborted) throw new Error('Precise stats request aborted');
    const page = await client.queryStats(
      { since: period.from ?? 0, until: period.to, limit: PAGE_SIZE, after },
      { signal: options.signal },
    );
    for (const session of page.sessions) {
      if (session.id && !sessions.has(session.id)) sessions.set(session.id, session);
      if (sessions.size >= limit) break;
    }
    if (sessions.size >= limit || !page.next) break;
    if (
      after &&
      page.next.startedAt === after.startedAt &&
      page.next.id === after.id
    ) {
      // A hub that does not advance would loop forever; keep what we have.
      break;
    }
    after = page.next;
  }

  return [...sessions.values()];
}
