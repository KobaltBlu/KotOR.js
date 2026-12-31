export type Rgb = readonly [r: number, g: number, b: number];
export type PictureShape = "dot" | "ring" | "star" | "streak" | "smoke";
export type RecipePart = "soft" | "thick" | "points" | "uneven";

/** How a picture is drawn. The same recipe always draws the same picture. */
export interface PictureRecipe {
  shape: PictureShape;
  /** Pixels to a side of the whole picture. */
  size: number;
  /** These go from 0 to 1. */
  soft: number;
  thick: number;
  uneven: number;
  /** Rays of a star. */
  points: number;
  seed: number;
  /** How many to a side of the sheet, each a little different. */
  across: number;
  /** Where it is faint, in between and bright. */
  colors: readonly [Rgb, Rgb, Rgb];
  /** It adds light, so it is black where nothing is. Otherwise it is see-through there. */
  glows: boolean;
}

export const SHAPES: Record<PictureShape, { name: string; uses: readonly RecipePart[] }> = {
  dot: { name: "Soft dot", uses: ["soft"] },
  ring: { name: "Ring", uses: ["thick", "soft", "uneven"] },
  star: { name: "Star", uses: ["points", "thick", "soft", "uneven"] },
  streak: { name: "Streak", uses: ["thick", "soft", "uneven"] },
  smoke: { name: "Smoke", uses: ["soft", "uneven"] },
};
/** Only one that has something left to chance can differ from the next. */
export const canVary = ({ shape, uneven }: PictureRecipe): boolean => SHAPES[shape].uses.includes("uneven") && uneven > 0;

export const PICTURE_SIZES = [64, 128, 256, 512] as const;
/** How many of them a sheet can have to a side. */
export const SHEET_SIDES = [1, 2, 4] as const;
export const MOST_RAYS = 24;

const WHITE: Rgb = [1, 1, 1];
export const FIRST_RECIPE: PictureRecipe = {
  shape: "dot", size: 128, soft: 0.5, thick: 0.3, uneven: 0.4, points: 4, seed: 1, across: 1, colors: [WHITE, WHITE, WHITE], glows: true,
};

const clamp = (value: number): number => Math.min(1, Math.max(0, value));
const ease = (from: number, to: number, value: number): number => {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};
const bell = (value: number): number => Math.exp(-value * value);

/** Numbers from 0 to 1 that are the same for the same seed. */
function chance(seed: number): () => number {
  let state = Math.imul(seed, 0x9e3779b1) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 0x100000000;
  };
}

/** A bumpy line around a circle, from 0 to 1, that meets itself. */
function aroundNoise(next: () => number): (turn: number) => number {
  const waves = [2, 3, 5, 8, 13, 21].map((count) => ({ count, strength: (0.4 + next() * 0.6) / Math.sqrt(count), shift: next() * 7 }));
  const most = waves.reduce((sum, { strength }) => sum + strength, 0);
  return (turn) => clamp(0.5 + waves.reduce((sum, { count, strength, shift }) => sum + strength * Math.cos(count * turn + shift), 0) / most);
}

const CELLS = 64;
/** Clouds, from 0 to 1. */
function cloudNoise(next: () => number): (x: number, y: number) => number {
  const grid = Float32Array.from({ length: CELLS * CELLS }, next);
  const at = (x: number, y: number): number => grid[(y & (CELLS - 1)) * CELLS + (x & (CELLS - 1))];
  const smooth = (x: number, y: number): number => {
    const [left, top] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [ease(0, 1, x - left), ease(0, 1, y - top)];
    const upper = at(left, top) * (1 - u) + at(left + 1, top) * u;
    const lower = at(left, top + 1) * (1 - u) + at(left + 1, top + 1) * u;
    return upper * (1 - v) + lower * v;
  };
  return (x, y) => (smooth(x, y) * 8 + smooth(x * 2 + 11, y * 2 + 5) * 4 + smooth(x * 4 + 23, y * 4 + 17) * 2 + smooth(x * 8 + 37, y * 8 + 31)) / 15;
}

/** How bright a shape is at a place, from -1 to 1 each way, before its edge is faded. No line is thinner than a pixel, or it would go dim. */
function shapeOf({ shape, soft, thick, uneven, points }: PictureRecipe, pixel: number, next: () => number): (x: number, y: number) => number {
  if (shape === "dot") {
    const width = 0.08 + soft * 0.37;
    return (x, y) => bell(Math.hypot(x, y) / width) * 0.75 + Math.exp(-Math.hypot(x, y) / (width * 1.4)) * 0.35;
  }
  if (shape === "ring") {
    const around = aroundNoise(next);
    const width = Math.max(pixel, 0.015 + thick * 0.13);
    const glow = 0.02 + soft * 0.3;
    return (x, y) => {
      const off = Math.hypot(x, y) - 0.72;
      const strength = 1 - uneven * around(Math.atan2(y, x));
      return bell(off / width) * (0.4 + 0.6 * strength) + (off < 0 ? Math.exp(off / glow) * soft * 0.6 * strength : 0);
    };
  }
  if (shape === "star") {
    const lengths = Array.from({ length: points }, () => 0.9 * (1 - uneven * 0.7 * next()));
    const width = Math.max(pixel, 0.008 + thick * 0.06);
    const middle = 0.05 + soft * 0.2;
    return (x, y) => {
      const far = Math.hypot(x, y);
      // The first ray points up.
      const turn = ((Math.atan2(x, -y) / (Math.PI * 2)) * points + points) % points;
      const nearest = Math.round(turn) % points;
      const aside = far * Math.sin(Math.min(Math.PI / 2, (Math.abs(turn - Math.round(turn)) * Math.PI * 2) / points));
      return bell(far / middle) + Math.exp(-aside / width) * (1 - ease(0, lengths[nearest], far)) * 0.9;
    };
  }
  if (shape === "streak") {
    const around = aroundNoise(next);
    const width = Math.max(pixel, 0.03 + thick * 0.3);
    return (x, y) => bell(x / width) * (1 - ease(0.8 - soft * 0.75, 0.97, Math.abs(y))) * (1 - uneven * 0.8 * around(y * Math.PI));
  }
  const cloud = cloudNoise(next);
  const [atX, atY] = [next() * CELLS, next() * CELLS];
  return (x, y) => {
    const body = 1 - ease(0.05 + (1 - soft) * 0.35, 0.95, Math.hypot(x, y) + (cloud(atX + x * 3, atY + y * 3) - 0.5) * uneven * 0.9);
    return body * (1 - uneven + uneven * ease(0.2, 0.75, cloud(atX + 9 + x * 5, atY + 9 + y * 5)));
  };
}

/** Pixels as red, green, blue and alpha from the top left. */
export function drawPicture(recipe: PictureRecipe): Uint8Array {
  const { shape, size, seed, colors: [faint, middle, bright], glows } = recipe;
  const across = canVary(recipe) ? recipe.across : 1;
  const pixels = new Uint8Array(size * size * 4);
  const side = size / across;
  for (let each = 0; each < across * across; each++) {
    const brightness = shapeOf(recipe, 2 / side, chance(seed * 1000 + each));
    const [left, top] = [(each % across) * side, Math.floor(each / across) * side];
    for (let row = 0; row < side; row++) {
      for (let column = 0; column < side; column++) {
        const [x, y] = [((column + 0.5) / side) * 2 - 1, ((row + 0.5) / side) * 2 - 1];
        // Nothing reaches the edge, where it would be cut off or show in the next one of a sheet.
        const edge = shape === "streak" ? 1 - ease(0.6, 0.97, Math.abs(x)) : 1 - ease(0.75, 0.97, Math.hypot(x, y));
        const value = clamp(brightness(x, y) * edge);
        const [from, to, part] = value < 0.5 ? [faint, middle, value * 2] : [middle, bright, value * 2 - 1];
        const at = ((top + row) * size + left + column) * 4;
        for (let i = 0; i < 3; i++) pixels[at + i] = Math.round((from[i] + (to[i] - from[i]) * part) * (glows ? value : 1) * 255);
        pixels[at + 3] = glows ? 255 : Math.round(value * 255);
      }
    }
  }
  return pixels;
}
