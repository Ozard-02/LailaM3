import type { PerformanceModeSetting } from '@/core/device-tier';
import type { ChromeRadius } from '@/theme/tokens';
import type {
  DownloadQuality,
  StreamQuality,
  SwipeAction,
  ThemePreference,
} from '@/stores/settings';

export const STREAM_QUALITIES: { value: StreamQuality; label: string; hint: string }[] = [
  { value: 'raw', label: 'Original', hint: 'Stream the file as stored (format=raw)' },
  { value: 'opus', label: 'Opus', hint: 'Server transcodes to Opus when available' },
  { value: 'mp3', label: 'MP3', hint: 'Widest compatibility; server transcodes' },
];

const GB = 1024 ** 3;

export const OFFLINE_LIMITS: { value: number | null; label: string }[] = [
  { value: null, label: 'Off' },
  { value: 5 * GB, label: '5 GB' },
  { value: 10 * GB, label: '10 GB' },
  { value: 25 * GB, label: '25 GB' },
  { value: 50 * GB, label: '50 GB' },
];

export const DOWNLOAD_QUALITIES: { value: DownloadQuality; label: string; hint: string }[] = [
  { value: 'original', label: 'Original', hint: 'Download the file exactly as stored' },
  { value: 'opus', label: 'Opus 128', hint: 'Smaller files; server transcodes to Opus' },
  { value: 'mp3', label: 'MP3 192', hint: 'Smaller files; widest compatibility' },
];

export const PARALLEL_DOWNLOADS = [1, 2, 3, 4, 5, 6].map((count) => ({
  value: count,
  label: String(count),
}));

export const SWIPE_ACTIONS: { value: SwipeAction; label: string }[] = [
  { value: 'playNext', label: 'Add to next' },
  { value: 'addToQueue', label: 'Add to queue' },
  { value: 'download', label: 'Download' },
  { value: 'none', label: 'None' },
];

export const THEME_PREFERENCES: { value: ThemePreference; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'System' },
];

export const CHROME_SHAPES: { value: ChromeRadius; label: string }[] = [
  { value: 'pill', label: 'Pill' },
  { value: 'rounded', label: 'Rounded' },
  { value: 'soft', label: 'Soft' },
];

export const PERFORMANCE_MODES: { value: PerformanceModeSetting; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
];

export function labelOf<T>(
  options: readonly { value: T; label: string }[],
  value: T,
): string {
  return options.find((option) => Object.is(option.value, value))?.label ?? String(value);
}
