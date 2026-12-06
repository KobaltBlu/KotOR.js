/**
 * Data for the menu void (the steel fog behind full-screen menus): the layout
 * of the fog volume and god ray map the WebGPU GUI bakes, and how fast each
 * fog layer drifts.
 */

/**
 * The baked fog volume: far, mid and near fog fields over one tile and one
 * loop. A tile is one unit of the void's p (the screen's width), and every
 * field repeats across it and around the loop, so it wraps without a seam.
 */
export const GUI_FOG_VOLUME = Object.freeze({
  /** Texels across a tile, both ways. */
  size: 160,
  /** Frames along depth; the void filters between neighbours. */
  frameCount: 32,
  /** Seconds before the fog's evolution loops (64 s / 32 frames: 2 s apart). */
  periodSeconds: 64.0,
});

/** Texels across the god ray map. */
export const GUI_GOD_RAY_SIZE = 512;

/** Texels across the edge noise a menu background fades with over the void. */
export const GUI_EDGE_NOISE_SIZE = 256;

/**
 * How fast each fog layer drifts, in tiles per second (x, y): far, mid, near.
 * Different speeds and directions make the layers slide past each other.
 */
export const GUI_FOG_DRIFT: readonly (readonly [number, number])[] = Object.freeze([
  Object.freeze([0.00706, -0.0032] as const),
  Object.freeze([-0.00875, 0.00391] as const),
  Object.freeze([0.00714, 0.00333] as const),
]);

/**
 * Each layer's scroll at `seconds`, wrapped to 0..1 tile (far xy, mid xy,
 * near xy), written into `out`.
 */
export function fogScrollOffsets(seconds: number, out: number[] = new Array(6).fill(0)): number[] {
  for (let layer = 0; layer < GUI_FOG_DRIFT.length; layer++) {
    const [vx, vy] = GUI_FOG_DRIFT[layer];
    out[layer * 2] = wrapUnit(seconds * vx);
    out[layer * 2 + 1] = wrapUnit(seconds * vy);
  }
  return out;
}

function wrapUnit(value: number): number {
  return value - Math.floor(value);
}

/**
 * The Space look's star layers, far to near: cell size in pixels at 1080
 * lines (one star at most per cell) and how fast each drifts, in cells per
 * second. Nearer layers have bigger cells and move faster, for parallax.
 */
export const GUI_STAR_LAYERS: readonly { cellPixels: number; drift: readonly [number, number] }[] = Object.freeze([
  Object.freeze({ cellPixels: 22, drift: Object.freeze([0.12, 0.018] as const) }),
  Object.freeze({ cellPixels: 40, drift: Object.freeze([0.16, 0.024] as const) }),
  Object.freeze({ cellPixels: 75, drift: Object.freeze([0.2, 0.03] as const) }),
]);

/**
 * Star cells repeat after this many, so a layer's offset can wrap without a
 * jump; far wider than any screen.
 */
export const GUI_STAR_PERIOD_CELLS = 4096;

/** Each star layer's drift at `seconds`, in cells, wrapped to the star period (far xy, mid xy, near xy). */
export function starOffsets(seconds: number, out: number[] = new Array(6).fill(0)): number[] {
  GUI_STAR_LAYERS.forEach(({ drift }, layer) => {
    out[layer * 2] = wrapPeriod(seconds * drift[0]);
    out[layer * 2 + 1] = wrapPeriod(seconds * drift[1]);
  });
  return out;
}

function wrapPeriod(cells: number): number {
  return cells - Math.floor(cells / GUI_STAR_PERIOD_CELLS) * GUI_STAR_PERIOD_CELLS;
}

/**
 * The mist's mote layers, far to near: cell size in pixels at 1080 lines and
 * drift in cells per second (y up). Nearer motes cross the screen faster.
 */
export const GUI_MOTE_LAYERS: readonly { cellPixels: number; drift: readonly [number, number] }[] = Object.freeze([
  Object.freeze({ cellPixels: 28, drift: Object.freeze([0.02, 0.1] as const) }),
  Object.freeze({ cellPixels: 64, drift: Object.freeze([0.015, 0.07] as const) }),
  Object.freeze({ cellPixels: 170, drift: Object.freeze([0.01, 0.045] as const) }),
]);

/** Each mote layer's drift at `seconds`, in cells, wrapped to the cell period (far xy, mid xy, near xy). */
export function moteOffsets(seconds: number, out: number[] = new Array(6).fill(0)): number[] {
  GUI_MOTE_LAYERS.forEach(({ drift }, layer) => {
    out[layer * 2] = wrapPeriod(seconds * drift[0]);
    out[layer * 2 + 1] = wrapPeriod(seconds * drift[1]);
  });
  return out;
}

/**
 * The void's tint per game and how far the wash is graded toward it: KotOR's
 * cool steel as drawn, TSL's warmer bronze to sit with its frames.
 */
export const GUI_VOID_PALETTE = Object.freeze({
  kotor: Object.freeze({ color: Object.freeze([0.42, 0.50, 0.60] as const), grade: 0 }),
  tsl: Object.freeze({ color: Object.freeze([0.60, 0.50, 0.40] as const), grade: 0.8 }),
});

/** How long the jump to lightspeed lasts as a Space menu opens, in seconds. */
export const GUI_HYPERSPACE_SECONDS = 0.45;

/**
 * The jump's strength `elapsed` seconds after a menu opened: 1 at once,
 * easing to 0 (the stars settle) by {@link GUI_HYPERSPACE_SECONDS}.
 */
export function hyperspaceWarp(elapsed: number): number {
  if (!(elapsed >= 0) || elapsed >= GUI_HYPERSPACE_SECONDS) return 0;
  const left = 1 - elapsed / GUI_HYPERSPACE_SECONDS;
  return left * left * left;
}
