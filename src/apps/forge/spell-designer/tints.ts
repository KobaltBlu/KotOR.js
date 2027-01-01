import { fingerprint } from "@apps/forge/helpers/fingerprint";
import type { Rgb } from "@apps/forge/spell-designer/drawPicture";
import type { Pixels } from "@apps/forge/spell-designer/pictures";

const STEM = 8;

/** What the copy of a picture in another color is called. It is the same every time, so there is one file for each. */
export function tintedName(picture: string, color: Rgb): string {
  const name = picture.toLowerCase();
  const [, a, b] = fingerprint(new TextEncoder().encode(`${name} ${color.map((value) => Math.round(value * 255)).join(" ")}`)).split(".");
  return `${name.slice(0, STEM)}_${(a + b).slice(0, 15 - Math.min(STEM, name.length))}`.slice(0, 16);
}

const brightest = (pixels: Uint8Array, i: number): number => Math.max(pixels[i], pixels[i + 1], pixels[i + 2]);

/** Whether a picture has a color of its own, going by what can be seen of it. */
export function isColored({ pixels }: Pixels): boolean {
  let color = 0;
  let light = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const most = brightest(pixels, i) * pixels[i + 3];
    color += most - Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) * pixels[i + 3];
    light += most;
  }
  return light > 0 && color / light > 0.12;
}

/** A picture in one color, as bright everywhere as it was. */
export function tint({ pixels, ...size }: Pixels, [r, g, b]: Rgb): Pixels {
  const tinted = new Uint8Array(pixels.length);
  for (let i = 0; i < pixels.length; i += 4) {
    const bright = brightest(pixels, i);
    tinted.set([bright * r, bright * g, bright * b, pixels[i + 3]].map(Math.round), i);
  }
  return { ...size, pixels: tinted };
}
