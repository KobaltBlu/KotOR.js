export type Rgb = readonly [r: number, g: number, b: number];
export type PictureShape = "dot" | "ring" | "star" | "streak" | "smoke" | "runes" | "crack" | "ribbon" | "ghost";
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
  /** Rays of a star, signs of a rune circle or branches of a crack. */
  points: number;
  seed: number;
  /** How many to a side of the sheet, each a little different. */
  across: number;
  /** Where it is faint, in between and bright. */
  colors: readonly [Rgb, Rgb, Rgb];
  /** It adds light, so it is black where nothing is. Otherwise it is see-through there. */
  glows: boolean;
}

export const SHAPES: Record<PictureShape, { name: string; uses: readonly RecipePart[]; points?: string; isChance?: boolean }> = {
  dot: { name: "Soft dot", uses: ["soft"] },
  ring: { name: "Ring", uses: ["thick", "soft", "uneven"] },
  star: { name: "Star", uses: ["points", "thick", "soft", "uneven"], points: "Rays" },
  streak: { name: "Streak", uses: ["thick", "soft", "uneven"] },
  smoke: { name: "Smoke", uses: ["soft", "uneven"] },
  runes: { name: "Rune circle", uses: ["points", "thick", "soft", "uneven"], points: "Signs", isChance: true },
  crack: { name: "Crack", uses: ["points", "thick", "soft", "uneven"], points: "Branches", isChance: true },
  ribbon: { name: "Ribbon", uses: ["thick", "soft", "uneven"] },
  ghost: { name: "Ghost", uses: ["soft", "uneven"] },
};
/** Only one that has something left to chance can differ from the next. */
export const canVary = ({ shape, uneven }: PictureRecipe): boolean => !!SHAPES[shape].isChance || (SHAPES[shape].uses.includes("uneven") && uneven > 0);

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

type Line = readonly [fromX: number, fromY: number, toX: number, toY: number, from: number, to: number];

/** Lines with a glow beside them, drawn ahead. Each has a width at both its ends. */
function linesOf(lines: readonly Line[], pixel: number, soft: number): (x: number, y: number) => number {
  const side = Math.round(2 / pixel);
  const drawn = new Float32Array(side * side);
  const glow = 0.015 + soft * 0.05;
  const at = (value: number): number => Math.min(side - 1, Math.max(0, Math.floor((value + 1) / pixel)));
  for (const [ax, ay, bx, by, from, to] of lines) {
    const reach = Math.max(from, to) * 2 + glow * 4;
    const [dx, dy] = [bx - ax, by - ay];
    const long = dx * dx + dy * dy || 1;
    for (let row = at(Math.min(ay, by) - reach); row <= at(Math.max(ay, by) + reach); row++) {
      for (let column = at(Math.min(ax, bx) - reach); column <= at(Math.max(ax, bx) + reach); column++) {
        const [x, y] = [(column + 0.5) * pixel - 1, (row + 0.5) * pixel - 1];
        const along = clamp(((x - ax) * dx + (y - ay) * dy) / long);
        const off = Math.hypot(x - ax - dx * along, y - ay - dy * along);
        const width = Math.max(pixel * 0.7, from + (to - from) * along);
        const value = bell(off / width) + Math.exp(-off / glow) * soft * 0.5;
        const i = row * side + column;
        if (value > drawn[i]) drawn[i] = value;
      }
    }
  }
  return (x, y) => drawn[at(y) * side + at(x)];
}

/** A sign of a few strokes from a stem, standing outward at a turn of the circle. */
function signAt(turn: number, far: number, tall: number, width: number, next: () => number): Line[] {
  const place = (x: number, y: number): [number, number] => {
    const [away, aside] = [far + y * tall, x * tall * 0.65];
    return [Math.cos(turn) * away - Math.sin(turn) * aside, Math.sin(turn) * away + Math.cos(turn) * aside];
  };
  const pick = (all: readonly number[]): number => all[Math.floor(next() * all.length)];
  const line = (a: [number, number], b: [number, number]): Line => [...a, ...b, width, width];
  const stem = pick([-1, 0, 1]);
  const strokes = [line(place(stem, -1), place(stem, 1))];
  for (let i = 2 + Math.floor(next() * 2); i > 0; i--) strokes.push(line(place(stem, pick([-1, -0.33, 0.33, 1])), place(pick([-1, 0, 1].filter((x) => x !== stem)), pick([-1, -0.33, 0.33, 1]))));
  return strokes;
}

function runeCircle({ soft, thick, uneven, points }: PictureRecipe, pixel: number, next: () => number): (x: number, y: number) => number {
  const width = 0.004 + thick * 0.016;
  const lines: Line[] = [];
  const tall = Math.min(0.075, 1.9 / points);
  for (let i = 0; i < points; i++) lines.push(...signAt((i * Math.PI * 2) / points, 0.79, tall, width, next));
  // Thorns point in from the second ring.
  const thorns = Math.max(3, Math.round(points / 2));
  for (let i = 0; i < thorns; i++) {
    const turn = (i * Math.PI * 2) / thorns;
    const to = i % 2 ? 0.47 : 0.56;
    lines.push([Math.cos(turn) * 0.67, Math.sin(turn) * 0.67, Math.cos(turn) * to, Math.sin(turn) * to, width * 3.2, width * 0.3]);
  }
  const inside = Math.max(3, Math.round(points / 3));
  for (let i = 0; i < inside; i++) lines.push(...signAt(((i + 0.5) * Math.PI * 2) / inside, 0.23, Math.min(0.065, 0.5 / inside), width, next));
  const drawn = linesOf(lines, pixel, soft);
  const cloud = cloudNoise(next);
  const rings = [[0.93, 1], [0.885, 0.5], [0.67, 0.7], [0.4, 0.9], [0.355, 0.5]];
  return (x, y) => {
    const far = Math.hypot(x, y);
    const ring = rings.reduce((most, [at, strength]) => {
      const off = Math.abs(far - at);
      return Math.max(most, strength * (bell(off / Math.max(pixel * 0.7, width)) + Math.exp(-off / (0.015 + soft * 0.05)) * soft * 0.5));
    }, 0);
    return Math.max(ring, drawn(x, y)) * (1 - uneven * 0.75 * cloud(20 + x * 4, 20 + y * 4));
  };
}

function crackLines({ thick, uneven, points }: PictureRecipe, next: () => number): Line[] {
  const lines: Line[] = [];
  const walk = (x: number, y: number, heading: number, long: number, width: number, splits: number): void => {
    const steps = Math.max(2, Math.round(long / 0.09));
    for (let i = 0; i < steps; i++) {
      const turn = heading + (next() - 0.5) * (0.5 + uneven * 2);
      const [toX, toY] = [x + Math.cos(turn) * (long / steps), y + Math.sin(turn) * (long / steps)];
      const [from, to] = [width * (1 - i / steps), width * (1 - (i + 1) / steps)];
      if (Math.hypot(toX, toY) > 0.92) return;
      lines.push([x, y, toX, toY, from, to]);
      if (splits && i && next() < 0.45) walk(toX, toY, heading + (next() < 0.5 ? -1 : 1) * (0.5 + next() * 0.6), (long * (steps - i) / steps) * (0.35 + next() * 0.4), to * 0.75, splits - 1);
      [x, y] = [toX, toY];
    }
  };
  const begin = next() * Math.PI * 2;
  for (let i = 0; i < points; i++) walk(0, 0, begin + ((i + (next() - 0.5) * 0.5) * Math.PI * 2) / points, 0.9 * (1 - uneven * 0.45 * next()), 0.012 + thick * 0.06, 2);
  return lines;
}

/** Threads that wind about one another from side to side. Its ends meet, so it can flow along a shape for ever. */
function ribbon({ soft, thick, uneven }: PictureRecipe, pixel: number, next: () => number): (x: number, y: number) => number {
  const [first, second, third] = [next() * 7, next() * 7, next() * 7];
  const around = aroundNoise(next);
  const width = Math.max(pixel, 0.04 + thick * 0.2);
  return (x, y) => {
    const turn = (x + 1) * Math.PI;
    const wave = (count: number, shift: number, far: number): number => far * uneven * Math.sin(turn * count + shift);
    const threads = bell((y - wave(1, first, 0.3)) / width) + 0.6 * bell((y - wave(2, second, 0.42)) / (width * 0.7)) + 0.35 * bell((y - wave(3, third, 0.5)) / (width * 0.5));
    return (threads + 0.45 * soft * bell(y / 0.5)) * (1 - uneven * 0.6 * around(turn));
  };
}

/** A face with hollow eyes and an open mouth, in a veil that comes apart below. */
function ghost({ soft, uneven }: PictureRecipe, next: () => number): (x: number, y: number) => number {
  const cloud = cloudNoise(next);
  const [atX, atY, open] = [next() * CELLS, next() * CELLS, 0.85 + next() * 0.3];
  const hole = (x: number, y: number, wide: number, tall: number): number => 1 - ease(0.35, 1.25, Math.hypot(x / wide, y / tall));
  return (toSide, y) => {
    const drift = cloud(atX + toSide * 2, atY + y * 2) - 0.5;
    const x = toSide + drift * uneven * 0.6 * ease(-0.3, 0.9, y);
    const wide = 0.3 - 0.13 * ease(-0.35, 0.16, y);
    const far = Math.hypot(x / wide, (y + 0.32) / 0.43);
    const head = 1 - ease(0.45, 1.25, far);
    const veil = (1 - ease(0.25, 1, Math.abs(x) / (0.44 + 0.2 * ease(-0.4, 0.6, y)))) * ease(-0.98, -0.6, y) * (1 - ease(0, 0.92, y));
    const strands = 1 - uneven * 0.75 * Math.sin(x * 26 + drift * 5 + atX) ** 2;
    let value = veil * strands * (0.25 + soft * 0.4) * (1 - 0.7 * head) + head * (0.5 + 0.35 * cloud(atX + 9 + x * 6, atY + y * 6)) + 0.16 * bell((far - 0.8) / 0.16);
    for (const side of [-1, 1]) value *= 1 - 0.95 * hole(x - side * 0.115, y + 0.35 + side * x * 0.3, 0.09, 0.09);
    return value * (1 - 0.95 * hole(x, y + 0.05, 0.065, 0.16 * open));
  };
}

/** How bright a shape is at a place, from -1 to 1 each way, before its edge is faded. No line is thinner than a pixel, or it would go dim. */
function shapeOf(recipe: PictureRecipe, pixel: number, next: () => number): (x: number, y: number) => number {
  const { shape, soft, thick, uneven, points } = recipe;
  if (shape === "runes") return runeCircle(recipe, pixel, next);
  if (shape === "crack") return linesOf(crackLines(recipe, next), pixel, soft);
  if (shape === "ribbon") return ribbon(recipe, pixel, next);
  if (shape === "ghost") return ghost(recipe, next);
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

/** What is left of it this near the edge. Nothing reaches that, where it would be cut off or show in the next one of a sheet. */
function fadeOf(shape: PictureShape, x: number, y: number): number {
  if (shape === "streak") return 1 - ease(0.6, 0.97, Math.abs(x));
  if (shape === "ribbon") return 1 - ease(0.6, 0.97, Math.abs(y));
  return 1 - ease(shape === "runes" || shape === "crack" ? 0.945 : 0.75, 0.97, Math.hypot(x, y));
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
        const value = clamp(brightness(x, y) * fadeOf(shape, x, y));
        const [from, to, part] = value < 0.5 ? [faint, middle, value * 2] : [middle, bright, value * 2 - 1];
        const at = ((top + row) * size + left + column) * 4;
        for (let i = 0; i < 3; i++) pixels[at + i] = Math.round((from[i] + (to[i] - from[i]) * part) * (glows ? value : 1) * 255);
        pixels[at + 3] = glows ? 255 : Math.round(value * 255);
      }
    }
  }
  return pixels;
}
