import { create } from 'zustand';
import type { PerformanceModeSetting } from '@/core/device-tier';
import type { ChromeRadius } from '@/theme/tokens';
import { logger } from '@/core/utils/logger';
import { settingsRepository } from '@/services/settingsRepository';
import { registerFlusher } from '@/services/persistFlush';

export type StreamQuality = 'raw' | 'opus' | 'mp3';
export type DownloadQuality = 'original' | 'opus' | 'mp3';
export type SwipeAction = 'playNext' | 'addToQueue' | 'download' | 'none';
export type ThemePreference = 'system' | 'dark' | 'light';

export interface SettingsState {
  quality: StreamQuality;
  maxBitRate: number | undefined;
  showCodecBadge: boolean;
  reduceBlur: boolean;
  /** Auto follows the device RAM; On/Off override it. */
  performanceMode: PerformanceModeSetting;
  /** Dark is the default; System follows the device, Light is explicit. */
  themePreference: ThemePreference;
  /** Legacy global hub URL, used only for servers without an override. */
  hubUrl: string;
  /** Per-`serverKey` manual Segue hub URL; an empty string disables the fallback. */
  hubUrlByServer: Record<string, string>;
  swipeLeftAction: SwipeAction;
  swipeRightAction: SwipeAction;
  /** Keep playing random library songs when a queue ends. */
  continueWithRadio: boolean;
  /** Trash playlist id per `serverKey(server)`. */
  trashPlaylistIds: Record<string, string>;
  accentColor: string | null;
  parallelDownloads: number;
  downloadQuality: DownloadQuality;
  /** Local download budget in bytes; null means unlimited. */
  offlineLimitBytes: number | null;
  chromeRadius: ChromeRadius;
  setQuality: (quality: StreamQuality) => void;
  setMaxBitRate: (value: number | undefined) => void;
  toggleCodecBadge: () => void;
  toggleReduceBlur: () => void;
  setPerformanceMode: (mode: PerformanceModeSetting) => void;
  setThemePreference: (preference: ThemePreference) => void;
  setHubUrl: (url: string) => void;
  setHubUrlForServer: (serverKey: string, url: string) => void;
  setSwipeAction: (side: 'left' | 'right', action: SwipeAction) => void;
  toggleContinueWithRadio: () => void;
  setTrashPlaylist: (serverKey: string, playlistId: string | null) => void;
  setAccentColor: (color: string | null) => void;
  setParallelDownloads: (count: number) => void;
  setDownloadQuality: (quality: DownloadQuality) => void;
  setOfflineLimit: (bytes: number | null) => void;
  setChromeRadius: (radius: ChromeRadius) => void;
}

const VALUE_KEYS = [
  'quality',
  'maxBitRate',
  'showCodecBadge',
  'reduceBlur',
  'performanceMode',
  'themePreference',
  'hubUrl',
  'hubUrlByServer',
  'swipeLeftAction',
  'swipeRightAction',
  'continueWithRadio',
  'trashPlaylistIds',
  'accentColor',
  'parallelDownloads',
  'downloadQuality',
  'offlineLimitBytes',
  'chromeRadius',
] as const satisfies readonly (keyof SettingsState)[];

function values(state: SettingsState): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of VALUE_KEYS) result[key] = state[key];
  return result;
}

function pick(saved: Record<string, unknown>): Partial<SettingsState> {
  const result: Record<string, unknown> = {};
  for (const key of VALUE_KEYS) {
    if (key in saved) result[key] = saved[key];
  }
  return result as Partial<SettingsState>;
}

/** Resolve a per-server Segue hub URL, falling back to the legacy global one. */
export function resolveHubUrl(
  state: Pick<SettingsState, 'hubUrl' | 'hubUrlByServer'>,
  serverKey: string,
): string {
  if (Object.prototype.hasOwnProperty.call(state.hubUrlByServer, serverKey)) {
    return state.hubUrlByServer[serverKey] ?? '';
  }
  return state.hubUrl ?? '';
}

export const useSettingsStore = create<SettingsState>()((set) => ({
  quality: 'raw',
  maxBitRate: undefined,
  showCodecBadge: true,
  reduceBlur: false,
  performanceMode: 'auto',
  themePreference: 'dark',
  hubUrl: '',
  hubUrlByServer: {},
  swipeLeftAction: 'addToQueue',
  swipeRightAction: 'playNext',
  continueWithRadio: true,
  trashPlaylistIds: {},
  accentColor: null,
  parallelDownloads: 2,
  downloadQuality: 'original',
  offlineLimitBytes: null,
  chromeRadius: 'pill',
  setQuality: (quality) => set({ quality }),
  setMaxBitRate: (maxBitRate) => set({ maxBitRate }),
  toggleCodecBadge: () => set((state) => ({ showCodecBadge: !state.showCodecBadge })),
  toggleReduceBlur: () => set((state) => ({ reduceBlur: !state.reduceBlur })),
  setPerformanceMode: (performanceMode) => set({ performanceMode }),
  setThemePreference: (themePreference) => set({ themePreference }),
  setHubUrl: (hubUrl) => set({ hubUrl }),
  setHubUrlForServer: (serverKey, url) =>
    set((state) => ({
      hubUrlByServer: { ...state.hubUrlByServer, [serverKey]: url.trim() },
    })),
  setSwipeAction: (side, action) =>
    set(side === 'left' ? { swipeLeftAction: action } : { swipeRightAction: action }),
  toggleContinueWithRadio: () =>
    set((state) => ({ continueWithRadio: !state.continueWithRadio })),
  setTrashPlaylist: (serverKey, playlistId) =>
    set((state) => {
      const next = { ...state.trashPlaylistIds };
      if (playlistId) next[serverKey] = playlistId;
      else delete next[serverKey];
      return { trashPlaylistIds: next };
    }),
  setAccentColor: (accentColor) => set({ accentColor }),
  setParallelDownloads: (count) =>
    set({ parallelDownloads: Math.max(1, Math.min(6, Math.round(count))) }),
  setDownloadQuality: (downloadQuality) => set({ downloadQuality }),
  setOfflineLimit: (offlineLimitBytes) => set({ offlineLimitBytes }),
  setChromeRadius: (chromeRadius) => set({ chromeRadius }),
}));

const isTest = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
let ready = isTest;
let writeChain: Promise<void> = Promise.resolve();

/**
 * Resolves after the first settings read (or immediately under tests). The
 * root layout keeps the native splash up until then, so the first frame already
 * has the saved theme, accent and chrome shape instead of flashing defaults.
 */
export const settingsReady: Promise<void> = (
  isTest
    ? Promise.resolve()
    : settingsRepository
        .load()
        .then((saved) => {
          if (saved) useSettingsStore.setState(pick(saved));
        })
        .catch((error) => {
          logger.warn('Could not load settings', { error });
        })
).finally(() => {
  ready = true;
});

if (!isTest) {
  useSettingsStore.subscribe((state, previous) => {
    if (!ready) return;
    if (state === previous) return;
    writeChain = writeChain
      .catch(() => undefined)
      .then(() => settingsRepository.save(values(state)))
      .catch((error) => {
        logger.warn('Could not save settings', { error });
      });
  });

  registerFlusher({ flush: () => writeChain });
}
