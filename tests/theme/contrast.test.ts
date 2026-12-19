import { describe, expect, it } from 'vitest';
import { darkColors, lightColors, type Colors } from '@/theme/colors';
import { ACCENT_PRESETS, accentPair } from '@/theme/palette';

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Parses the hex and rgba() forms used by the theme tokens. */
function parseColor(value: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const digits = hex[1]!;
    return {
      r: Number.parseInt(digits.slice(0, 2), 16),
      g: Number.parseInt(digits.slice(2, 4), 16),
      b: Number.parseInt(digits.slice(4, 6), 16),
      a: 1,
    };
  }
  const rgba = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (rgba) {
    const [r = 0, g = 0, b = 0, a = 1] = rgba[1]!
      .split(',')
      .map((part) => Number.parseFloat(part.trim()));
    return { r, g, b, a };
  }
  throw new Error(`Unsupported colour: ${value}`);
}

function composite(foreground: Rgba, background: Rgba): Rgba {
  if (foreground.a >= 1) return foreground;
  return {
    r: foreground.r * foreground.a + background.r * (1 - foreground.a),
    g: foreground.g * foreground.a + background.g * (1 - foreground.a),
    b: foreground.b * foreground.a + background.b * (1 - foreground.a),
    a: 1,
  };
}

function channel(value: number): number {
  const normalised = value / 255;
  return normalised <= 0.04045
    ? normalised / 12.92
    : ((normalised + 0.055) / 1.055) ** 2.4;
}

function luminance({ r, g, b }: Rgba): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(foreground: string, background: string): number {
  const back = parseColor(background);
  const front = composite(parseColor(foreground), back);
  const [light, dark] = [luminance(front), luminance(back)].sort((a, b) => b - a);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const textTones = ['text', 'textSecondary', 'textTertiary'] as const;
const surfaces = ['background', 'surface', 'elevated'] as const;

function checkTheme(name: string, colors: Colors) {
  describe(`${name} text contrast`, () => {
    for (const surface of surfaces) {
      for (const tone of textTones) {
        it(`${tone} on ${surface} meets WCAG AA`, () => {
          expect(contrast(colors[tone], colors[surface])).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  });
}

checkTheme('dark', darkColors);
checkTheme('light', lightColors);

describe('filled action contrast', () => {
  it('keeps accent swipe actions readable with white labels', () => {
    expect(contrast('#FFFFFF', darkColors.accentSolid)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#FFFFFF', lightColors.accentSolid)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps warning swipe actions readable with dark ink', () => {
    expect(contrast('#111113', darkColors.warning)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#111113', lightColors.warning)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps trash swipe actions readable in both themes', () => {
    expect(contrast('#111113', darkColors.danger)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#FFFFFF', lightColors.danger)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('accent presets', () => {
  it('names the purple accent Lilac #DFADF9', () => {
    expect(ACCENT_PRESETS.find((preset) => preset.value === '#DFADF9')).toEqual({
      name: 'Lilac',
      value: '#DFADF9',
    });
  });

  it('keeps Lilac readable on dark and light surfaces', () => {
    const pair = accentPair('#DFADF9');
    expect(contrast(pair.accent, darkColors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(pair.solid, lightColors.surface)).toBeGreaterThanOrEqual(4.5);
  });
});
