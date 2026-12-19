import {
  Download,
  Info,
  Palette,
  Server,
  Shuffle,
  SlidersHorizontal,
  type LucideIcon,
} from '@/ui/icons';

export type SettingsSectionId =
  | 'account'
  | 'playback'
  | 'downloads'
  | 'appearance'
  | 'gestures'
  | 'about';

export interface SettingsSectionMeta {
  id: SettingsSectionId;
  title: string;
  description: string;
  icon: LucideIcon;
}

/**
 * Wide enough for a readable category column beside the detail pane. Also
 * covers the Z Flip 7 unfolded landscape window (~960dp) without splitting into
 * a cramped 1000dp-only layout.
 */
export const SETTINGS_TWO_PANE_MIN_WIDTH = 920;

export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = [
  {
    id: 'account',
    title: 'Account',
    description: 'Server, services and the saved session.',
    icon: Server,
  },
  {
    id: 'playback',
    title: 'Playback',
    description: 'Streaming quality and what happens when the queue ends.',
    icon: SlidersHorizontal,
  },
  {
    id: 'downloads',
    title: 'Downloads and storage',
    description: 'Download behaviour and what lives on this device.',
    icon: Download,
  },
  {
    id: 'appearance',
    title: 'Appearance',
    description: 'Theme, accent, shape and performance.',
    icon: Palette,
  },
  {
    id: 'gestures',
    title: 'Gestures',
    description: 'Swipe actions and the queue trash playlist.',
    icon: Shuffle,
  },
  {
    id: 'about',
    title: 'About',
    description: 'Version and shortcuts.',
    icon: Info,
  },
];

export function settingsSection(id: string | undefined): SettingsSectionMeta | undefined {
  return SETTINGS_SECTIONS.find((section) => section.id === id);
}
