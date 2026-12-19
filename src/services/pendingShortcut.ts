export interface PendingShortcut {
  target?: string;
  id?: string;
  shortcut?: string;
}

let pending: PendingShortcut | null = null;

/** Remember a shortcut long enough to survive a sign-in screen. */
export function setPendingShortcut(shortcut: PendingShortcut): void {
  pending = shortcut;
}

/** Consume the pending shortcut exactly once. */
export function takePendingShortcut(): PendingShortcut | null {
  const value = pending;
  pending = null;
  return value;
}
