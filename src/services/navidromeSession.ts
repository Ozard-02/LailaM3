export interface NavidromeSessionRecord {
  token: string;
  /** When this token was last issued or refreshed. */
  refreshedAt: number;
}

/**
 * Web session storage. A bearer JWT must not live in localStorage: it is kept
 * in memory only and disappears when the tab closes.
 */
const memory = new Map<string, NavidromeSessionRecord>();

export async function readSession(key: string): Promise<NavidromeSessionRecord | null> {
  return memory.get(key) ?? null;
}

export async function writeSession(
  key: string,
  record: NavidromeSessionRecord,
  _remember: boolean,
): Promise<void> {
  memory.set(key, record);
}

export async function clearSession(key: string): Promise<void> {
  memory.delete(key);
}
