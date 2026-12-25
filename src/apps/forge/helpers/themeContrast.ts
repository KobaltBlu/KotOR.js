/**
 * @file themeContrast.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

type Rgb = [number, number, number];

/** The WCAG AA contrast for normal text. */
export const READABLE = 4.5;

export function parseColor(value: string): Rgb | undefined {
  const text = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)?.[1];
  if (hex) {
    const full = hex.length === 3 ? hex.replace(/./g, "$&$&") : hex;
    return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16)) as Rgb;
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : undefined;
}

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const first = parseColor(a);
  const second = parseColor(b);
  if (!first || !second) return 1;
  const [dark, light] = [luminance(first), luminance(second)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

/** White or near-black, whichever reads better on a filled background. */
export function textOn(background: string): string {
  return contrastRatio("#ffffff", background) >= contrastRatio("#111111", background) ? "#ffffff" : "#111111";
}

/**
 * The colour itself where it can be read as text on every given surface,
 * otherwise the nearest mix towards white or black that can.
 */
export function readableText(color: string, surfaces: string[]): string {
  const from = parseColor(color);
  const known = surfaces.filter((surface) => parseColor(surface));
  if (!from || !known.length) return color;
  const reads = (value: string) => known.every((surface) => contrastRatio(value, surface) >= READABLE);
  if (reads(color)) return color;
  const end = parseColor(textOn(known[0]))!;
  for (let share = 0.05; share < 1; share += 0.05) {
    const mixed = `rgb(${from.map((c, i) => Math.round(c + (end[i] - c) * share)).join(", ")})`;
    if (reads(mixed)) return mixed;
  }
  return textOn(known[0]);
}
