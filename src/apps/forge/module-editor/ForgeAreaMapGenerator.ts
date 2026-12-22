/**
 * The in-game area map from the walkmesh: a top-down floor plan in the style
 * of the shipped maps (light floor, darker toward its edges, on black, exits
 * marked in blue) and the ARE "Map" calibration that places the player and
 * map notes on it.
 *
 * Map pixels follow the game's map: a logical grid (440 x 256 in KotOR,
 * 588 x 294 in TSL), top-left origin, drawn over the texture's top-left
 * corner. A world point is turned by the North Axis, then placed on the grid
 * by the line through two calibration points (WorldPt1/2 at MapPt1/2).
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file ForgeAreaMapGenerator.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { PathFloorTriangle } from "./ForgeAreaPathGenerator";

export type AreaMapGame = 'kotor' | 'tsl';

/** The ARE "Map" fields the game reads to place things on the map. */
export interface AreaMapCalibration {
  northAxis: number;
  /** Fractions of the logical map grid (what the ARE stores as FLOAT). */
  mapPt1X: number;
  mapPt1Y: number;
  mapPt2X: number;
  mapPt2Y: number;
  worldPt1X: number;
  worldPt1Y: number;
  worldPt2X: number;
  worldPt2Y: number;
}

/** A line drawn over the floor: an exit, in the shipped maps' blue. */
export interface AreaMapMarker {
  x: number;
  y: number;
  /** Direction the line runs (radians, 0 = +X). */
  angle: number;
  /** Length (metres). */
  length: number;
}

export interface AreaMapOptions {
  game?: AreaMapGame;
  /** Which way is up: 0 +Y (as built), 1 -Y, 2 -X, 3 +X. Omitted, a tall area is turned on its side when that shows it larger. */
  northAxis?: number;
  /** Space kept clear round the floor (logical map pixels). */
  margin?: number;
  markers?: AreaMapMarker[];
  /**
   * A top-down picture of the rooms, taken as {@link areaMapShot} says
   * (its size, top row first, 4 bytes a pixel). The floor plan is laid
   * over it: the walkable floor washed light, the rest a little darker.
   */
  backdrop?: AreaMapBackdrop;
}

export interface AreaMapBackdrop {
  width: number;
  height: number;
  rgba: ArrayLike<number>;
}

/**
 * Where to take the rooms' picture for the map: straight down over
 * `center`, `right` and `up` the world directions of the picture's right
 * and top, covering `widthMetres` by `heightMetres`, at `pixelWidth` by
 * `pixelHeight`.
 */
export interface AreaMapShot {
  northAxis: number;
  center: { x: number; y: number };
  right: { x: number; y: number };
  up: { x: number; y: number };
  widthMetres: number;
  heightMetres: number;
  pixelWidth: number;
  pixelHeight: number;
}

export interface AreaMapResult {
  width: number;
  height: number;
  /** Top row first, 4 bytes a pixel. */
  rgba: Uint8Array;
  calibration: AreaMapCalibration;
}

/** Texture size: the shipped maps are all 512 x 256. */
const TEXTURE = { width: 512, height: 256 } as const;
const LOGICAL: Record<AreaMapGame, { width: number; height: number }> = {
  kotor: { width: 440, height: 256 },
  tsl: { width: 588, height: 294 },
};
/** Supersampling per texture pixel side, for smooth edges. */
const SUPER = 4;
/** Over a picture of the rooms: how far the walkable floor is lifted toward white, and how bright the rest stays. */
const FLOOR_WASH = 0.45;
const OFF_FLOOR = 0.7;

/** A world point turned by the North Axis, as the game turns it before placing it on the map. */
export function turnByNorthAxis(x: number, y: number, northAxis: number): { x: number; y: number } {
  switch(northAxis){
    case 1: return { x: -x, y: -y };
    case 2: return { x: y, y: -x };
    case 3: return { x: -y, y: x };
    default: return { x, y };
  }
}

/** The world point that turns to (x, y). */
function unturn(x: number, y: number, northAxis: number): { x: number; y: number } {
  switch(northAxis){
    case 1: return { x: -x, y: -y };
    case 2: return { x: -y, y: x };
    case 3: return { x: y, y: -x };
    default: return { x, y };
  }
}

/**
 * A world point as the map lays it out: turned by the North Axis, then, for
 * axes 2 and 3, half a turn more. The shipped maps run that way round and the
 * game's minimap arrow expects it.
 */
function place(x: number, y: number, northAxis: number): { x: number; y: number } {
  const q = turnByNorthAxis(x, y, northAxis);
  return northAxis >= 2 ? { x: -q.x, y: -q.y } : q;
}

/** The world point that {@link place} lays out at (x, y). */
function unplace(x: number, y: number, northAxis: number): { x: number; y: number } {
  return northAxis >= 2 ? unturn(-x, -y, northAxis) : unturn(x, y, northAxis);
}

/**
 * Where a world point lands on the logical map grid, the way the game works
 * it out (calibration points truncated to whole pixels, result rounded).
 */
export function worldToMapPixel(calibration: AreaMapCalibration, x: number, y: number, game: AreaMapGame = 'kotor'): { x: number; y: number } {
  const { width, height } = LOGICAL[game];
  const p1x = Math.trunc(calibration.mapPt1X * width), p1y = Math.trunc(calibration.mapPt1Y * height);
  const p2x = Math.trunc(calibration.mapPt2X * width), p2y = Math.trunc(calibration.mapPt2Y * height);
  const w1 = turnByNorthAxis(calibration.worldPt1X, calibration.worldPt1Y, calibration.northAxis);
  const w2 = turnByNorthAxis(calibration.worldPt2X, calibration.worldPt2Y, calibration.northAxis);
  const local = turnByNorthAxis(x, y, calibration.northAxis);
  const scaleX = (w2.x - w1.x) / (p2x - p1x);
  const scaleY = (w2.y - w1.y) / (p2y - p1y);
  return {
    x: Math.trunc((local.x - (w1.x - p1x * scaleX)) / scaleX + 0.5),
    y: Math.trunc((local.y - (w1.y - p1y * scaleY)) / scaleY + 0.5),
  };
}

/** How the floor sits on the map: the turn, the scale and where it is placed. */
function mapLayout(triangles: PathFloorTriangle[], options: AreaMapOptions) {
  const game = options.game ?? 'kotor';
  const logical = LOGICAL[game];
  const margin = options.margin ?? 8;
  // Texture pixels per logical pixel (1 in KotOR; TSL's grid is finer than its texture).
  const texPerLogical = TEXTURE.width / Math.max(logical.width, TEXTURE.width);
  const contentWidth = Math.min(TEXTURE.width, logical.width * texPerLogical);
  const contentHeight = Math.min(TEXTURE.height, logical.height * texPerLogical);

  const boundsFor = (axis: number) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for(const t of triangles){
      for(const p of [t.a, t.b, t.c]){
        const q = place(p.x, p.y, axis);
        minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
        minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
      }
    }
    const rangeX = Math.max(maxX - minX, 0.01), rangeY = Math.max(maxY - minY, 0.01);
    // Metres per logical pixel, keeping the area's shape.
    const scale = Math.max(rangeX / (logical.width - 2 * margin), rangeY / (logical.height - 2 * margin));
    return { minX, minY, maxX, maxY, rangeX, rangeY, scale };
  };
  let northAxis = options.northAxis ?? 0;
  if(options.northAxis === undefined){
    // A tall area turns on its side when that shows it clearly larger.
    if(boundsFor(3).scale < boundsFor(0).scale * 0.9) northAxis = 3;
  }
  const b = boundsFor(northAxis);
  const s = b.scale;
  // Logical pixel of the turned floor's left and top edges, centring it.
  const left = (logical.width - b.rangeX / s) / 2;
  const top = (logical.height - b.rangeY / s) / 2;
  const toLogical = (lx: number, ly: number) => ({ x: left + (lx - b.minX) / s, y: top + (b.maxY - ly) / s });
  const fromLogical = (px: number, py: number) => unplace(b.minX + (px - left) * s, b.maxY - (py - top) * s, northAxis);
  // Supersamples per logical pixel.
  const sub = SUPER / texPerLogical;
  return { game, logical, texPerLogical, contentWidth, contentHeight, northAxis, b, s, left, top, toLogical, fromLogical, sub };
}

/** Where to take the picture of the rooms that {@link generateAreaMap} lays the floor plan over. */
export function areaMapShot(triangles: PathFloorTriangle[], options: AreaMapOptions = {}): AreaMapShot | null {
  if(!triangles.length) return null;
  const { northAxis, fromLogical, sub, s } = mapLayout(triangles, options);
  const W = TEXTURE.width * SUPER, H = TEXTURE.height * SUPER;
  const center = fromLogical(W / sub / 2, H / sub / 2);
  return {
    northAxis,
    center,
    right: unplace(1, 0, northAxis),
    up: unplace(0, 1, northAxis),
    widthMetres: (W / sub) * s,
    heightMetres: (H / sub) * s,
    pixelWidth: W,
    pixelHeight: H,
  };
}

/** Draw the area map for these floor triangles. */
export function generateAreaMap(triangles: PathFloorTriangle[], options: AreaMapOptions = {}): AreaMapResult | null {
  if(!triangles.length) return null;
  const { logical, texPerLogical, contentWidth, contentHeight, northAxis, b, s, left, top, toLogical, fromLogical, sub } = mapLayout(triangles, options);

  // Two whole-pixel calibration points at opposite corners of the floor.
  const p1x = Math.round(left), p1y = Math.round(top);
  let p2x = Math.round(left + b.rangeX / s), p2y = Math.round(top + b.rangeY / s);
  if(p2x === p1x) p2x++;
  if(p2y === p1y) p2y++;
  const w1 = fromLogical(p1x, p1y), w2 = fromLogical(p2x, p2y);
  // Stored a tenth of a pixel in, so the game's truncation lands on the whole pixel.
  const calibration: AreaMapCalibration = {
    northAxis,
    mapPt1X: (p1x + 0.1) / logical.width,
    mapPt1Y: (p1y + 0.1) / logical.height,
    mapPt2X: (p2x + 0.1) / logical.width,
    mapPt2Y: (p2y + 0.1) / logical.height,
    worldPt1X: w1.x, worldPt1Y: w1.y,
    worldPt2X: w2.x, worldPt2Y: w2.y,
  };

  // Rasterise the floor at SUPER samples per texture pixel side.
  const W = TEXTURE.width * SUPER, H = TEXTURE.height * SUPER;
  const inside = new Uint8Array(W * H);
  for(const t of triangles){
    const pts = [t.a, t.b, t.c].map((p) => {
      const q = place(p.x, p.y, northAxis);
      const l = toLogical(q.x, q.y);
      return { x: l.x * sub, y: l.y * sub };
    });
    const minX = Math.max(0, Math.floor(Math.min(pts[0].x, pts[1].x, pts[2].x)));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(pts[0].x, pts[1].x, pts[2].x)));
    const minY = Math.max(0, Math.floor(Math.min(pts[0].y, pts[1].y, pts[2].y)));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(pts[0].y, pts[1].y, pts[2].y)));
    const [a, c, d] = pts;
    const area = (c.x - a.x) * (d.y - a.y) - (c.y - a.y) * (d.x - a.x);
    if(Math.abs(area) < 1e-9) continue;
    for(let y = minY; y <= maxY; y++){
      const sy = y + 0.5;
      for(let x = minX; x <= maxX; x++){
        const sx = x + 0.5;
        const e0 = (c.x - a.x) * (sy - a.y) - (c.y - a.y) * (sx - a.x);
        const e1 = (d.x - c.x) * (sy - c.y) - (d.y - c.y) * (sx - c.x);
        const e2 = (a.x - d.x) * (sy - d.y) - (a.y - d.y) * (sx - d.x);
        if(area > 0 ? (e0 >= 0 && e1 >= 0 && e2 >= 0) : (e0 <= 0 && e1 <= 0 && e2 <= 0)) inside[y * W + x] = 1;
      }
    }
  }
  // Pinholes between triangles that don't quite meet are filled.
  for(let y = 1; y < H - 1; y++){
    for(let x = 1; x < W - 1; x++){
      const i = y * W + x;
      if(!inside[i] && inside[i - 1] && inside[i + 1] && inside[i - W] && inside[i + W]) inside[i] = 1;
    }
  }

  // Distance in from the floor's edge (supersamples, chamfer 3-4), for the shading.
  const dist = new Float32Array(W * H);
  for(let i = 0; i < W * H; i++) dist[i] = inside[i] ? 1e9 : 0;
  for(let y = 1; y < H - 1; y++){
    for(let x = 1; x < W - 1; x++){
      const i = y * W + x;
      if(!dist[i]) continue;
      dist[i] = Math.min(dist[i], dist[i - 1] + 3, dist[i - W] + 3, dist[i - W - 1] + 4, dist[i - W + 1] + 4);
    }
  }
  for(let y = H - 2; y > 0; y--){
    for(let x = W - 2; x > 0; x--){
      const i = y * W + x;
      if(!dist[i]) continue;
      dist[i] = Math.min(dist[i], dist[i + 1] + 3, dist[i + W] + 3, dist[i + W + 1] + 4, dist[i + W - 1] + 4);
    }
  }

  // Exits: lines over the floor.
  const marks = new Uint8Array(W * H);
  for(const m of options.markers ?? []){
    const dx = Math.cos(m.angle) * m.length / 2, dy = Math.sin(m.angle) * m.length / 2;
    const ends = [[m.x - dx, m.y - dy], [m.x + dx, m.y + dy]].map(([x, y]) => {
      const q = place(x, y, northAxis);
      const l = toLogical(q.x, q.y);
      return { x: l.x * sub, y: l.y * sub };
    });
    const half = Math.max(1.5 * SUPER, 0.35 / s * sub);
    const steps = Math.ceil(Math.hypot(ends[1].x - ends[0].x, ends[1].y - ends[0].y)) + 1;
    for(let k = 0; k <= steps; k++){
      const cx = ends[0].x + (ends[1].x - ends[0].x) * k / steps;
      const cy = ends[0].y + (ends[1].y - ends[0].y) * k / steps;
      for(let y = Math.floor(cy - half); y <= Math.ceil(cy + half); y++){
        for(let x = Math.floor(cx - half); x <= Math.ceil(cx + half); x++){
          if(x < 0 || y < 0 || x >= W || y >= H) continue;
          if(Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= half) marks[y * W + x] = 1;
        }
      }
    }
  }

  // Shade each supersample and average down to the texture.
  const rim = 1.2 * SUPER * 3; // about a texture pixel, in chamfer units
  const fade = Math.max(rim * 2, 1.5 / s * sub * 3); // the edge shading runs about 1.5 m in
  const rgba = new Uint8Array(TEXTURE.width * TEXTURE.height * 4);
  const backdrop = options.backdrop && options.backdrop.width === W && options.backdrop.height === H ? options.backdrop.rgba : null;
  for(let ty = 0; ty < TEXTURE.height; ty++){
    for(let tx = 0; tx < TEXTURE.width; tx++){
      let r = 0, g = 0, bl = 0;
      if(tx < contentWidth + 1 && ty < contentHeight + 1){
        for(let sy = 0; sy < SUPER; sy++){
          for(let sx = 0; sx < SUPER; sx++){
            const i = (ty * SUPER + sy) * W + tx * SUPER + sx;
            if(marks[i]){
              r += 40; g += 70; bl += 230;
              continue;
            }
            const d = dist[i];
            if(backdrop){
              const pr = backdrop[i * 4], pg = backdrop[i * 4 + 1], pb = backdrop[i * 4 + 2];
              if(d){
                // The walkable floor: the picture washed toward white, a light rim at its edge.
                const wash = d <= rim ? 0.75 : FLOOR_WASH;
                r += pr + (255 - pr) * wash; g += pg + (255 - pg) * wash; bl += pb + (255 - pb) * wash;
              }else{
                r += pr * OFF_FLOOR; g += pg * OFF_FLOOR; bl += pb * OFF_FLOOR;
              }
              continue;
            }
            if(!d) continue;
            if(d <= rim){
              r += 222; g += 226; bl += 232;
              continue;
            }
            const k = Math.min(1, (d - rim) / fade);
            r += 120 + 80 * k; g += 124 + 80 * k; bl += 132 + 78 * k;
          }
        }
      }
      const o = (ty * TEXTURE.width + tx) * 4;
      const n = SUPER * SUPER;
      rgba[o] = Math.round(r / n);
      rgba[o + 1] = Math.round(g / n);
      rgba[o + 2] = Math.round(bl / n);
      rgba[o + 3] = 255;
    }
  }
  return { width: TEXTURE.width, height: TEXTURE.height, rgba, calibration };
}

/** An uncompressed 32-bit TGA of a top-row-first RGBA image (stored bottom row first, as TGA expects). */
export function encodeTga(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array(18 + width * height * 4);
  out[2] = 2; // uncompressed true colour
  out[12] = width & 0xff; out[13] = width >> 8;
  out[14] = height & 0xff; out[15] = height >> 8;
  out[16] = 32;
  out[17] = 8; // 8 alpha bits, bottom-left origin
  let o = 18;
  for(let y = height - 1; y >= 0; y--){
    for(let x = 0; x < width; x++){
      const i = (y * width + x) * 4;
      out[o++] = rgba[i + 2];
      out[o++] = rgba[i + 1];
      out[o++] = rgba[i];
      out[o++] = rgba[i + 3];
    }
  }
  return out;
}

/** The image in a TGA written by encodeTga (or any uncompressed 24/32-bit TGA), top row first. */
export function decodeTga(data: Uint8Array): { width: number; height: number; rgba: Uint8Array } | null {
  if(data.length < 18 || data[2] !== 2) return null;
  const width = data[12] | (data[13] << 8), height = data[14] | (data[15] << 8);
  const bpp = data[16] / 8;
  if(bpp !== 3 && bpp !== 4) return null;
  const topFirst = !!(data[17] & 0x20);
  const rgba = new Uint8Array(width * height * 4);
  let o = 18 + data[0];
  for(let row = 0; row < height; row++){
    const y = topFirst ? row : height - 1 - row;
    for(let x = 0; x < width; x++){
      const i = (y * width + x) * 4;
      rgba[i] = data[o + 2];
      rgba[i + 1] = data[o + 1];
      rgba[i + 2] = data[o];
      rgba[i + 3] = bpp === 4 ? data[o + 3] : 255;
      o += bpp;
    }
  }
  return { width, height, rgba };
}
