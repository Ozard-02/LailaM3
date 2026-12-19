import { requireOptionalNativeModule } from 'expo-modules-core';

export interface NativeShortcut {
  id: string;
  /** Long label shown in the launcher/routine picker. */
  name: string;
  /** Launcher short label; Android caps it at 10 characters. */
  shortName: string;
  playlistId?: string;
}

interface ShortcutsNativeModule {
  setShortcuts(items: NativeShortcut[]): Promise<number>;
  reportUsed(id: string): Promise<void>;
  clear(): Promise<void>;
}

const nativeModule = requireOptionalNativeModule<ShortcutsNativeModule>('Shortcuts');

export function shortcutsAvailable(): boolean {
  return Boolean(nativeModule);
}

/** Android-only; resolves 0 on web, Expo Go or API < 25. */
export async function setNativeShortcuts(items: NativeShortcut[]): Promise<number> {
  if (!nativeModule) return 0;
  return nativeModule.setShortcuts(items);
}

export async function reportNativeShortcutUsed(id: string): Promise<void> {
  if (!nativeModule) return;
  await nativeModule.reportUsed(id);
}

export async function clearNativeShortcuts(): Promise<void> {
  if (!nativeModule) return;
  await nativeModule.clear();
}
