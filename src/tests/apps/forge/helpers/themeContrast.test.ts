import { describe, expect, test } from '@jest/globals';
import { contrastRatio, parseColor, readableText, textOn, READABLE } from '@apps/forge/helpers/themeContrast';
import { BUILTIN_FORGE_THEMES } from '@apps/forge/settings/forgeTheme';

const SURFACES = ['bg', 'bg-elevated', 'bg-panel', 'bg-input', 'bg-hover', 'bg-active'] as const;

describe('theme contrast', () => {
  test('reads the colour formats a theme can hold', () => {
    expect(parseColor('#fff')).toEqual([255, 255, 255]);
    expect(parseColor('rgb(26, 178, 140)')).toEqual([26, 178, 140]);
    expect(parseColor('rgba(0, 0, 0, 0.5)')).toEqual([0, 0, 0]);
    expect(parseColor('rebeccapurple')).toBeUndefined();
  });

  test('matches the published ratios', () => {
    expect(contrastRatio('#000', '#fff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  test('keeps a colour that already reads', () => {
    expect(readableText('#ffffff', ['#1c1c1c'])).toBe('#ffffff');
  });

  test.each(BUILTIN_FORGE_THEMES.map((theme) => [theme.name, theme.colors] as const))('%s is readable throughout', (_name, colors) => {
    const surfaces = SURFACES.map((key) => colors[key]);
    const accent = readableText(colors.accent, surfaces);
    for (const surface of surfaces) {
      expect(contrastRatio(colors.text, surface)).toBeGreaterThanOrEqual(READABLE);
      expect(contrastRatio(colors['text-muted'], surface)).toBeGreaterThanOrEqual(READABLE);
      expect(contrastRatio(accent, surface)).toBeGreaterThanOrEqual(READABLE);
    }
    for (const fill of [colors.accent, colors['accent-hover'], colors.danger]) {
      expect(contrastRatio(textOn(fill), fill)).toBeGreaterThanOrEqual(READABLE);
    }
  });
});
