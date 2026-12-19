import * as SecureStore from 'expo-secure-store';
import { md5 } from 'js-md5';
import type { NavidromeSessionRecord } from './navidromeSession';

const PREFIX = 'laila.navidrome.session.';

/** Fast in-process copy; SecureStore is only read on a cold start. */
const memory = new Map<string, NavidromeSessionRecord>();

function storageKey(key: string): string {
  return `${PREFIX}${md5(key)}`;
}

export async function readSession(key: string): Promise<NavidromeSessionRecord | null> {
  const cached = memory.get(key);
  if (cached) return cached;
  try {
    const raw = await SecureStore.getItemAsync(storageKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NavidromeSessionRecord>;
    if (typeof parsed.token !== 'string' || typeof parsed.refreshedAt !== 'number') {
      return null;
    }
    const record = { token: parsed.token, refreshedAt: parsed.refreshedAt };
    memory.set(key, record);
    return record;
  } catch {
    return null;
  }
}

export async function writeSession(
  key: string,
  record: NavidromeSessionRecord,
  remember: boolean,
): Promise<void> {
  memory.set(key, record);
  try {
    if (remember) {
      await SecureStore.setItemAsync(storageKey(key), JSON.stringify(record));
    } else {
      await SecureStore.deleteItemAsync(storageKey(key));
    }
  } catch {
    // SecureStore can fail (locked device, unavailable keystore); the in-memory
    // session still works for this run.
  }
}

export async function clearSession(key: string): Promise<void> {
  memory.delete(key);
  try {
    await SecureStore.deleteItemAsync(storageKey(key));
  } catch {
    // Best effort.
  }
}
