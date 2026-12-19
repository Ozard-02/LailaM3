import type { ServerConfig } from '@/core/models';
import {
  NavidromeError,
  jwtExpiresAt,
  keepalive,
  login,
  type NativeSession,
} from '@/core/navidrome/api';
import { serverKey } from '@/core/servers/switch';
import {
  clearSession,
  readSession,
  writeSession,
  type NavidromeSessionRecord,
} from './navidromeSession';

/** Navidrome refreshes a sliding session on every native API response. */
export const SESSION_REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000;
/** Refresh slightly before the real expiry so a request cannot race it. */
const EXPIRY_MARGIN_MS = 60_000;

export class PasswordRequiredError extends Error {
  constructor() {
    super('A Navidrome password is needed for this server action.');
    this.name = 'PasswordRequiredError';
  }
}

export interface SessionOptions {
  remember: boolean;
  /** One-time password from the cover sheet; never persisted. */
  password?: string;
  forceLogin?: boolean;
}

export function isNavidrome(server: ServerConfig | null): boolean {
  return server?.serverType?.toLowerCase() === 'navidrome';
}

/**
 * Configs saved before native-API detection have no `serverType` yet. Keep the
 * cover action visible while `refreshServerInfo` fills it in; a non-Navidrome
 * server still fails with the explicit unsupported-server message.
 */
export function supportsPlaylistCovers(server: ServerConfig | null): boolean {
  const type = server?.serverType?.toLowerCase();
  return type === 'navidrome' || type === undefined;
}

function isUsable(record: NavidromeSessionRecord): boolean {
  const expiresAt = jwtExpiresAt(record.token);
  return expiresAt === null || expiresAt > Date.now() + EXPIRY_MARGIN_MS;
}

async function rememberRefreshed(
  server: ServerConfig,
  options: SessionOptions,
  refreshedToken: string | null,
): Promise<void> {
  if (!refreshedToken) return;
  await writeSession(
    serverKey(server),
    { token: refreshedToken, refreshedAt: Date.now() },
    options.remember,
  );
}

async function storeLogin(
  server: ServerConfig,
  options: SessionOptions,
  session: NativeSession,
): Promise<string> {
  const record = { token: session.token, refreshedAt: Date.now() };
  await writeSession(serverKey(server), record, options.remember);
  return record.token;
}

/**
 * Return a valid JWT, using the persisted session or the password that is
 * currently in memory. Never stores the password.
 */
export async function ensureSession(
  server: ServerConfig,
  options: SessionOptions,
): Promise<string> {
  const key = serverKey(server);
  if (!options.forceLogin) {
    const existing = await readSession(key);
    if (existing && isUsable(existing)) return existing.token;
    if (existing) await clearSession(key);
  }

  const password = options.password ?? server.password;
  if (!password) throw new PasswordRequiredError();
  return storeLogin(server, options, await login(server, password));
}

/**
 * Run a native API action with the current JWT. A 401 invalidates the token,
 * performs one password login (when a password is available) and retries the
 * action once. Mutations are never retried in a loop.
 */
export async function withSession<T>(
  server: ServerConfig,
  options: SessionOptions,
  action: (token: string) => Promise<{ result: T; refreshedToken: string | null }>,
): Promise<T> {
  let token = await ensureSession(server, options);
  try {
    const outcome = await action(token);
    await rememberRefreshed(server, options, outcome.refreshedToken);
    return outcome.result;
  } catch (error) {
    if (!(error instanceof NavidromeError) || error.status !== 401) throw error;
    await clearSession(serverKey(server));
    const password = options.password ?? server.password;
    if (!password) throw new PasswordRequiredError();
    token = await storeLogin(server, options, await login(server, password));
    const outcome = await action(token);
    await rememberRefreshed(server, options, outcome.refreshedToken);
    return outcome.result;
  }
}

/**
 * Foreground keepalive. Silent, no retry storm, no request without a stored
 * token or when the token is already expired.
 */
export async function keepSessionAlive(
  server: ServerConfig,
  remember: boolean,
): Promise<void> {
  if (!isNavidrome(server)) return;
  const key = serverKey(server);
  const record = await readSession(key);
  if (!record) return;
  if (!isUsable(record)) {
    await clearSession(key);
    return;
  }
  if (Date.now() - record.refreshedAt < SESSION_REFRESH_INTERVAL_MS) return;

  try {
    const refreshedToken = await keepalive(server, record.token);
    if (refreshedToken) {
      await writeSession(
        key,
        { token: refreshedToken, refreshedAt: Date.now() },
        remember,
      );
    }
  } catch (error) {
    if (error instanceof NavidromeError && error.status === 401) {
      await clearSession(key);
    }
  }
}

export async function signOut(server: ServerConfig): Promise<void> {
  await clearSession(serverKey(server));
}

export async function signOutAll(servers: ServerConfig[]): Promise<void> {
  await Promise.all(servers.map((server) => clearSession(serverKey(server))));
}
