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
