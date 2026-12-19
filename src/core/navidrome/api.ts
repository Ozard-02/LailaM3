import { safeParse } from 'valibot';
import type { ServerConfig } from '../models';
import { normalizeBaseUrl } from '../subsonic/params';
import { logger } from '../utils/logger';
import {
  NativeScrobbleSchema,
  NativeSongSchema,
  type NativeScrobble,
  type NativeSong,
} from './schemas';

export type { NativeScrobble, NativeSong } from './schemas';

const DEFAULT_TIMEOUT_MS = 15_000;
export const AUTHORIZATION_HEADER = 'X-ND-Authorization';

export type NativeRequestContext = 'cover' | 'history' | 'metadata' | 'generic';

export interface NativeSession {
  token: string;
  /** Refreshed token returned by Navidrome, when present. */
  refreshedToken: string | null;
}

export class NavidromeError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'NavidromeError';
    this.status = status;
  }
}

/** Navidrome native API base, respecting a reverse-proxy base path. */
export function navidromeUrl(config: Pick<ServerConfig, 'url'>, path: string): string {
  const base = normalizeBaseUrl(config.url);
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

function bearer(token: string): string {
  return `Bearer ${token}`;
}

function tokenFromHeader(response: Response): string | null {
  const value = response.headers.get(AUTHORIZATION_HEADER);
  if (!value) return null;
  return value.replace(/^Bearer\s+/i, '').trim() || null;
}

export function navidromeErrorMessage(
  status: number,
  context: NativeRequestContext = 'cover',
): string {
  if (status === 401) return 'The server session expired. Enter your password again.';
  if (status === 429) return 'Too many attempts. Wait a moment and try again.';

  if (context === 'history' || context === 'metadata') {
    switch (status) {
      case 400:
        return 'The server rejected the listening history request.';
      case 403:
        return 'This account cannot read listening history from this server.';
      case 404:
        return 'This server does not provide listening history. Navidrome 0.64 or newer is required.';
      default:
        return `The server returned HTTP ${status}.`;
    }
  }

  switch (status) {
    case 400:
      return 'The server rejected the image. Try a different JPG or PNG file.';
    case 403:
      return 'Cover uploads are disabled on this server. An admin can enable EnableArtworkUpload.';
    case 404:
      return 'This server does not support playlist cover uploads, or the playlist no longer exists.';
    case 413:
      return 'The image is too large for this server.';
    default:
      return `The server returned HTTP ${status}.`;
  }
}

async function nativeRequest(
  config: ServerConfig,
  path: string,
  init: RequestInit,
  token?: string,
  signal?: AbortSignal,
  stage?: string,
  context: NativeRequestContext = 'generic',
): Promise<{ response: Response; refreshedToken: string | null }> {
  if (signal?.aborted) throw new NavidromeError(0, 'Request cancelled.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);
  const suffix = stage ? ` (${stage})` : '';

  try {
    const headers: Record<string, string> = { ...config.headers };
    if (token) headers[AUTHORIZATION_HEADER] = bearer(token);
    for (const [key, value] of Object.entries(init.headers ?? {})) {
      headers[key] = value;
    }

    const response = await fetch(navidromeUrl(config, path), {
      ...init,
      headers,
      signal: controller.signal,
    });
    const refreshedToken = tokenFromHeader(response);
    if (!response.ok) {
      throw new NavidromeError(
        response.status,
        navidromeErrorMessage(response.status, context),
      );
    }
    return { response, refreshedToken };
  } catch (error) {
    if (error instanceof NavidromeError) throw error;
    logger.warn('Native API request failed', {
      path,
      method: init.method ?? 'GET',
      stage,
      error: error instanceof Error ? error.name : typeof error,
      message: error instanceof Error ? error.message : String(error),
    });
    if (signal?.aborted) throw new NavidromeError(0, 'Request cancelled.');
    if (error instanceof Error && error.name === 'AbortError') {
      throw new NavidromeError(0, `The server did not respond in time${suffix}.`);
    }
    throw new NavidromeError(0, `Could not reach the server${suffix}.`);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Exchange a username and password for a Navidrome JWT. The password is sent
 * once, over the existing server connection, and never stored by this module.
 */
export async function login(
  config: ServerConfig,
  password: string,
  signal?: AbortSignal,
): Promise<NativeSession> {
  let response: Response;
  let refreshedToken: string | null;
  try {
    const result = await nativeRequest(
      config,
      '/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: config.username, password }),
      },
      undefined,
      signal,
      'sign-in',
      'generic',
    );
    response = result.response;
    refreshedToken = result.refreshedToken;
  } catch (error) {
    if (error instanceof NavidromeError && error.status === 401) {
      throw new NavidromeError(
        401,
        'The password was not accepted. Check it and try again.',
      );
    }
    throw error;
  }
  const data = (await response.json().catch(() => null)) as { token?: unknown } | null;
  const token =
    typeof data?.token === 'string' && data.token.length > 0
      ? data.token
      : refreshedToken;
  if (!token) throw new NavidromeError(0, 'The server did not return a session token.');
  return { token, refreshedToken };
}

export async function uploadPlaylistCover(
  config: ServerConfig,
  token: string,
  playlistId: string,
  body: FormData,
  signal?: AbortSignal,
): Promise<string | null> {
  const { refreshedToken } = await nativeRequest(
    config,
    `/api/playlist/${encodeURIComponent(playlistId)}/image`,
    { method: 'POST', body },
    token,
    signal,
    'cover upload',
    'cover',
  );
  return refreshedToken;
}

export interface ScrobblePage {
  scrobbles: NativeScrobble[];
  /** `X-Total-Count` when the server sends it; null otherwise. */
  total: number | null;
  refreshedToken: string | null;
}

export interface ScrobbleQuery {
  /** Milliseconds since epoch; converted to Unix seconds for the server. */
  from?: number;
  to?: number;
  start: number;
  end: number;
}

/**
 * One page of the user's native scrobble history. Navidrome 0.64+ exposes the
 * `scrobbles` table at `/api/scrobble`; older servers answer 404.
 */
export async function getScrobbles(
  config: ServerConfig,
  token: string,
  query: ScrobbleQuery,
  signal?: AbortSignal,
): Promise<ScrobblePage> {
  const params = new URLSearchParams();
  if (query.from !== undefined) {
    params.set('from', String(Math.floor(query.from / 1000)));
  }
  if (query.to !== undefined) {
    params.set('to', String(Math.floor(query.to / 1000)));
  }
  params.set('_start', String(query.start));
  params.set('_end', String(query.end));
  params.set('_sort', 'submission_time');
  params.set('_order', 'asc');

  const { response, refreshedToken } = await nativeRequest(
    config,
    `/api/scrobble?${params.toString()}`,
    { method: 'GET' },
    token,
    signal,
    'listening history',
    'history',
  );

  const data = (await response.json().catch(() => null)) as unknown;
  if (!Array.isArray(data)) {
    throw new NavidromeError(0, 'The server returned an unexpected listening history response.');
  }

  const scrobbles: NativeScrobble[] = [];
  for (const row of data) {
    const parsed = safeParse(NativeScrobbleSchema, row);
    if (!parsed.success) {
      throw new NavidromeError(
        0,
        'The server returned an unexpected listening history response.',
      );
    }
    scrobbles.push(parsed.output);
  }

  const totalHeader = response.headers.get('X-Total-Count');
  const total =
    totalHeader !== null && Number.isFinite(Number(totalHeader))
      ? Number(totalHeader)
      : null;

  return { scrobbles, total, refreshedToken };
}

export interface NativeSongsPage {
  songs: NativeSong[];
  refreshedToken: string | null;
}

/**
 * Resolve native media ids in one request. The React-admin `filter` query is a
 * JSON object; an array of ids becomes an `IN` clause server-side.
 */
export async function getSongsByIds(
  config: ServerConfig,
  token: string,
  ids: readonly string[],
  signal?: AbortSignal,
): Promise<NativeSongsPage> {
  if (ids.length === 0) return { songs: [], refreshedToken: null };

  const params = new URLSearchParams();
  params.set('_filters', JSON.stringify({ id: [...ids] }));
  params.set('_start', '0');
  params.set('_end', String(ids.length));

  const { response, refreshedToken } = await nativeRequest(
    config,
    `/api/song?${params.toString()}`,
    { method: 'GET' },
    token,
    signal,
    'song metadata',
    'metadata',
  );

  const data = (await response.json().catch(() => null)) as unknown;
  if (!Array.isArray(data)) {
    throw new NavidromeError(0, 'The server returned an unexpected song response.');
  }

  const songs: NativeSong[] = [];
  for (const row of data) {
    const parsed = safeParse(NativeSongSchema, row);
    if (!parsed.success) {
      throw new NavidromeError(0, 'The server returned an unexpected song response.');
    }
    songs.push(parsed.output);
  }

  return { songs, refreshedToken };
}

/**
 * Keepalive refreshes the sliding JWT via the response header. Older servers
 * without `/api/keepalive` fall back to the authenticated playlist list.
 */
export async function keepalive(
  config: ServerConfig,
  token: string,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    const { refreshedToken } = await nativeRequest(
      config,
      '/api/keepalive/ping',
      { method: 'GET' },
      token,
      signal,
      'keepalive',
      'generic',
    );
    return refreshedToken;
  } catch (error) {
    if (!(error instanceof NavidromeError) || error.status !== 404) throw error;
    const { refreshedToken } = await nativeRequest(
      config,
      '/api/playlist',
      { method: 'GET' },
      token,
      signal,
      'keepalive fallback',
      'generic',
    );
    return refreshedToken;
  }
}

/** Best-effort expiry check straight from the JWT payload. */
export function jwtExpiresAt(token: string): number | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    if (typeof atob !== 'function') return null;
    const json = atob(padded);
    const match = /"exp"\s*:\s*(\d+)/.exec(json);
    return match ? Number(match[1]) * 1000 : null;
  } catch {
    return null;
  }
}
