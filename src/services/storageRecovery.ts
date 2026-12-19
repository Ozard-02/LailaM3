export interface StorageRecoveryState {
  required: boolean;
  /** A short, non-sensitive category for diagnostics and tests. */
  reason: string | null;
}

export class StorageRecoveryRequiredError extends Error {
  constructor() {
    super('Local storage could not be opened. Restart Laila to retry.');
    this.name = 'StorageRecoveryRequiredError';
  }
}

export function isStorageRecoveryRequired(error: unknown): boolean {
  return error instanceof StorageRecoveryRequiredError;
}

let state: StorageRecoveryState = { required: false, reason: null };
const listeners = new Set<() => void>();

export function getStorageRecoverySnapshot(): StorageRecoveryState {
  return state;
}

export function subscribeStorageRecovery(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Mark the local database as needing recovery. The first report wins. */
export function reportStorageRecovery(reason = 'database'): void {
  if (state.required) return;
  state = { required: true, reason };
  for (const listener of listeners) listener();
}

export function clearStorageRecovery(): void {
  if (!state.required) return;
  state = { required: false, reason: null };
  for (const listener of listeners) listener();
}

/** Test helper; production clears through a successful restart. */
export function resetStorageRecovery(): void {
  clearStorageRecovery();
}
