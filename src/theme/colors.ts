/** Pure colour tokens; kept separate so Node tests can load them without React Native. */

export const darkColors = {
  background: '#0B0B0D',
  surface: '#151518',
  elevated: '#1C1C20',
  elevated2: '#242429',
  border: 'rgba(255,255,255,0.12)',
  borderStrong: 'rgba(255,255,255,0.18)',
  text: '#F5F5F7',
  textSecondary: 'rgba(245,245,247,0.64)',
  textTertiary: 'rgba(245,245,247,0.56)',
  accent: '#FA2D48',
  accentSolid: '#D91E3A',
  accentSoft: 'rgba(250,45,72,0.16)',
  success: '#32D74B',
  warning: '#FFD60A',
  danger: '#FF453A',
  scrim: 'rgba(0,0,0,0.55)',
} as const;

export const lightColors = {
  background: '#F7F7F8',
  surface: '#FFFFFF',
  elevated: '#FFFFFF',
  elevated2: '#F0F0F2',
  border: 'rgba(0,0,0,0.10)',
  borderStrong: 'rgba(0,0,0,0.14)',
  text: '#111113',
  textSecondary: 'rgba(17,17,19,0.62)',
  textTertiary: 'rgba(17,17,19,0.58)',
  accent: '#E51B3D',
  accentSolid: '#C91532',
  accentSoft: 'rgba(229,27,61,0.12)',
  success: '#1B9C33',
  warning: '#B58900',
  danger: '#D70015',
  scrim: 'rgba(0,0,0,0.32)',
} as const;

export interface Colors {
  background: string;
  surface: string;
  elevated: string;
  elevated2: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  accent: string;
  /** Solid accent for filled buttons; always dark enough for white text. */
  accentSolid: string;
  accentSoft: string;
  success: string;
  warning: string;
  danger: string;
  scrim: string;
}
