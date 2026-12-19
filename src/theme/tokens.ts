import { Platform } from 'react-native';

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

/**
 * Radius ladder: artwork 10, card 16, sheet 22, pill full. Use the nearest
 * rung instead of ad-hoc 8/12/14/18 surface radii.
 */
export const radius = {
  artwork: 10,
  card: 16,
  sheet: 22,
  pill: 999,
} as const;

/** Shared shape for the compact mini player and the floating bottom tabs. */
export const chromeRadii = {
  pill: radius.pill,
  rounded: radius.sheet,
  soft: radius.card,
} as const;

export type ChromeRadius = keyof typeof chromeRadii;

export const typography = {
  display: {
    fontSize: 34,
    lineHeight: 38,
    fontWeight: '800' as const,
    letterSpacing: -0.8,
  },
  largeTitle: {
    fontSize: 30,
    lineHeight: 34,
    fontWeight: '800' as const,
    letterSpacing: -0.6,
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700' as const,
    letterSpacing: -0.3,
  },
  headline: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700' as const,
    letterSpacing: -0.2,
  },
  body: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '400' as const,
    letterSpacing: 0,
  },
  callout: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500' as const,
    letterSpacing: 0,
  },
  caption: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500' as const,
    letterSpacing: 0,
  },
  label: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700' as const,
    letterSpacing: 0.6,
    textTransform: 'uppercase' as const,
  },
} as const;

export const motion = {
  pressScale: 0.97,
  liftScale: 1.03,
  spring: { damping: 18, stiffness: 220, mass: 0.8 },
  snappySpring: { damping: 24, stiffness: 320, mass: 0.7 },
  /** Bottom sheets (queue, action sheets): critically damped, no overshoot. */
  /** Mini player ↔ full player morph (progress 0..1). */
  playerSpring: { damping: 30, stiffness: 420, mass: 0.6, overshootClamping: true },
  /** Snap-back after a swipe that did not commit; pass the gesture velocity. */
  releaseSpring: { damping: 26, stiffness: 320, mass: 0.7, overshootClamping: true },
  sheetSpring: { damping: 30, stiffness: 380, mass: 0.7, overshootClamping: true },
  fade: 220,
  paletteFade: 800,
} as const;

export const fontFamily = Platform.select({
  web: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  default: undefined,
});

export { darkColors, lightColors, type Colors } from './colors';
