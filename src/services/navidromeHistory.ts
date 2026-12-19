import {
  NavidromeError,
  getScrobbles,
  getSongsByIds,
  type NativeScrobble,
  type NativeSong,
} from '@/core/navidrome/api';
import type { ServerConfig, Track } from '@/core/models';
import { serverKey } from '@/core/servers/switch';
import type { StatsPlay } from '@/core/stats/types';
import { withSession } from './navidromeAuth';

export interface HistoryPlay extends StatsPlay {
  scrobbleId: number;
  trackId: string;
  /** The media id is no longer resolvable; totals still count the play. */
  metadataMissing: boolean;
}

export interface HistoryProgress {
  phase: 'history' | 'metadata';
  loaded: number;
  total: number | null;
}

export interface LoadedHistory {
  plays: HistoryPlay[];
  /** The server had more rows than the safety cap. */
  truncated: boolean;
}

export interface HistoryQuery {
  from?: number;
  to?: number;
}

export interface LoadHistoryOptions {
  remember: boolean;
  /** One-time password from the sheet; never persisted by this module. */
  password?: string;
  signal?: AbortSignal;
  onProgress?: (progress: HistoryProgress) => void;
}

/**
 * Navidrome 0.64+ exposes the native scrobble history. Older servers, and
 * non-Navidrome servers, answer 404; the UI shows an upgrade message instead
 * of pretending there is no listening data.
 */
export class HistoryUnsupportedError extends Error {
  constructor() {
    super('This server does not provide listening history. Navidrome 0.64 or newer is required.');
    this.name = 'HistoryUnsupportedError';
  }
}

const PAGE_SIZE = 500;
const METADATA_BATCH = 100;
/** Protect low-memory devices from a multi-year all-time query. */
const MAX_SCROBBLES = 20_000;
const MAX_METADATA = 20_000;
const CACHE_TTL_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 3;

interface CachedHistory extends LoadedHistory {
  at: number;
}

const historyCache = new Map<string, CachedHistory>();
const metadataCache = new Map<string, Map<string, Track>>();

function cacheKey(server: ServerConfig, query: HistoryQuery): string {
  return `${serverKey(server)}|${query.from ?? 'first'}|${query.to ?? 'last'}`;
}

function metadataFor(server: ServerConfig): Map<string, Track> {
  const key = serverKey(server);
  let map = metadataCache.get(key);
  if (!map) {
    map = new Map();
    metadataCache.set(key, map);
  }
  return map;
}

function trimMetadata(map: Map<string, Track>): void {
  while (map.size > MAX_METADATA) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) return;
    map.delete(oldest);
  }
}

function remember(key: string, value: LoadedHistory): void {
  if (historyCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = historyCache.keys().next().value;
    if (oldest !== undefined) historyCache.delete(oldest);
  }
  historyCache.set(key, { ...value, at: Date.now() });
}

function cached(key: string): LoadedHistory | null {
  const entry = historyCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > CACHE_TTL_MS) {
    historyCache.delete(key);
    return null;
  }
  return { plays: entry.plays, truncated: entry.truncated };
}

/** Test/logout helper; server keys already isolate normal app usage. */
export function clearHistoryCache(): void {
  historyCache.clear();
  metadataCache.clear();
}

function text(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function toTrack(song: NativeSong): Track {
  const albumId = text(song.albumId);
  return {
    id: song.id,
    title: text(song.title) ?? 'Unknown track',
    artist: text(song.artist),
    artistId: text(song.artistId),
    album: text(song.album),
    albumId,
    coverArt: albumId ?? song.id,
    duration: song.duration ?? undefined,
    genre: text(song.genre),
    year: song.year ?? undefined,
  };
}

function placeholderTrack(id: string): Track {
  return { id, title: 'Unavailable track' };
}

async function fetchScrobbles(
  server: ServerConfig,
  token: string,
  query: HistoryQuery,
  options: LoadHistoryOptions,
): Promise<{ rows: NativeScrobble[]; refreshedToken: string | null; truncated: boolean }> {
  const rows = new Map<number, NativeScrobble>();
  let currentToken = token;
  let refreshedToken: string | null = null;
  let total: number | null = null;
  let offset = 0;
  let truncated = false;

  for (;;) {
    const page = await getScrobbles(
      server,
      currentToken,
      {
        from: query.from,
        to: query.to,
        start: offset,
        end: offset + PAGE_SIZE,
      },
      options.signal,
    );
    if (page.refreshedToken) {
      currentToken = page.refreshedToken;
      refreshedToken = page.refreshedToken;
    }
    if (page.total !== null) total = page.total;
    let added = 0;
    for (const row of page.scrobbles) {
      if (rows.has(row.id)) continue;
      if (rows.size >= MAX_SCROBBLES) {
        truncated = true;
        break;
      }
      rows.set(row.id, row);
      added += 1;
    }
    offset += page.scrobbles.length;
    options.onProgress?.({ phase: 'history', loaded: rows.size, total });

    if (page.scrobbles.length === 0 || added === 0 || truncated) break;

    const moreExpected =
      total !== null ? offset < total : page.scrobbles.length >= PAGE_SIZE;
    if (rows.size >= MAX_SCROBBLES) {
      truncated = moreExpected;
      break;
    }
    if (!moreExpected) break;
  }

  return {
    rows: [...rows.values()].sort((a, b) => a.submissionTime - b.submissionTime),
    refreshedToken,
    truncated,
  };
}

async function resolveMetadata(
  server: ServerConfig,
  token: string,
  rows: readonly NativeScrobble[],
  options: LoadHistoryOptions,
  onToken: (token: string) => void,
): Promise<Map<string, Track>> {
  const metadata = metadataFor(server);
  const missing = [...new Set(rows.map((row) => row.mediaFileId))].filter(
    (id) => !metadata.has(id),
  );
  const total = missing.length;
  let currentToken = token;

  for (let index = 0; index < missing.length; index += METADATA_BATCH) {
    const batch = missing.slice(index, index + METADATA_BATCH);
    try {
      const page = await getSongsByIds(server, currentToken, batch, options.signal);
      if (page.refreshedToken) {
        currentToken = page.refreshedToken;
        onToken(currentToken);
      }
      for (const song of page.songs) metadata.set(song.id, toTrack(song));
    } catch (error) {
      // A server can reject the React-admin `filter` syntax or a batch can be
      // too long. Keep the affected plays in the totals and leave the ids
      // unresolved instead of failing the whole screen.
      if (
        !(error instanceof NavidromeError) ||
        (error.status !== 400 && error.status !== 404)
      ) {
        throw error;
      }
    }
    trimMetadata(metadata);
    options.onProgress?.({
      phase: 'metadata',
      loaded: Math.min(index + batch.length, total),
      total,
    });
  }

  return metadata;
}

/**
 * Load one period from Navidrome's native scrobble history. The server is the
 * source of truth: the result is per user and already merged across the WiFi
 * and cellular addresses of the same library. Only a short-lived in-memory
 * cache is kept; no listening rows are written to the local database.
 */
export async function loadHistory(
  server: ServerConfig,
  query: HistoryQuery,
  options: LoadHistoryOptions,
): Promise<LoadedHistory> {
  const key = cacheKey(server, query);
  const hit = cached(key);
  if (hit) return hit;

  try {
    const result = await withSession(
      server,
      { remember: options.remember, password: options.password },
      async (initialToken) => {
        let token = initialToken;
        let refreshedToken: string | null = null;
        const scrobbles = await fetchScrobbles(server, token, query, options);
        if (scrobbles.refreshedToken) {
          token = scrobbles.refreshedToken;
          refreshedToken = scrobbles.refreshedToken;
        }
        if (scrobbles.rows.length === 0) {
          return {
            result: { plays: [], truncated: false } satisfies LoadedHistory,
            refreshedToken,
          };
        }

        const metadata = await resolveMetadata(
          server,
          token,
          scrobbles.rows,
          options,
          (next) => {
            token = next;
            refreshedToken = next;
          },
        );

        const plays: HistoryPlay[] = scrobbles.rows.map((row) => ({
          scrobbleId: row.id,
          trackId: row.mediaFileId,
          playedAt: row.submissionTime * 1000,
          track: metadata.get(row.mediaFileId) ?? placeholderTrack(row.mediaFileId),
          metadataMissing: !metadata.has(row.mediaFileId),
        }));

        return {
          result: { plays, truncated: scrobbles.truncated } satisfies LoadedHistory,
          refreshedToken,
        };
      },
    );

    if (!options.signal?.aborted) remember(key, result);
    return result;
  } catch (error) {
    if (error instanceof NavidromeError && error.status === 404) {
      throw new HistoryUnsupportedError();
    }
    throw error;
  }
}
