import { TXIPROCEDURETYPE } from "@core/enums/graphics/txi/TXIPROCEDURETYPE";
import type { TXI } from "@core/resource/TXI";

/**
 * Textures that move by themselves (TXI proceduretype): "water" runs a
 * rippling height field, "arturo" a coarser one that swells between two
 * states, and either bends the texture's own picture by it (`distort`) or, on
 * a one-channel picture, is the picture (a water bump map). "random" is new
 * noise every frame. Both games run them the same way.
 */

const TWO_PI = Math.PI * 2;
/** The frame time the games' steps are counted in. */
const FRAME = 1 / 60;
/** A water field steps every other frame. */
const WATER_TICK = FRAME * 2;
/** An arturo field moves on every third of its 0.03 second beats. */
const ARTURO_TICK = 0.09;
const REST = 127;
const WATER_LOW = 40;
const WATER_HIGH = 215;

export type Random = () => number;

const rand = (random: Random, count: number): number => Math.min(count - 1, Math.floor(random() * count));

/** A height between texels, wrapping at the edges. */
export function sampleHeight(field: Float32Array, x: number, y: number, width: number, height: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const left = x0 % width, right = (x0 + 1) % width;
  const top = (y0 % height) * width, bottom = ((y0 + 1) % height) * width;
  const a = field[top + left] * (1 - fx) + field[top + right] * fx;
  const b = field[bottom + left] * (1 - fx) + field[bottom + right] * fx;
  return a * (1 - fy) + b * fy;
}

/** The water field: a grid of springs whose diagonal pull turns with two slow phases, set going by a random push each step. */
export class WaterField {
  readonly heights: Float32Array;
  private readonly velocity: Float32Array;
  private readonly next: Float32Array;
  private force = 0;
  private angle = 0;

  constructor(readonly width: number, readonly height: number, private readonly forceSpeed: number, private readonly angleSpeed: number, private readonly random: Random = Math.random) {
    this.heights = new Float32Array(width * height).fill(REST);
    this.velocity = new Float32Array(width * height);
    this.next = new Float32Array(width * height);
  }

  step(dt: number): void {
    const { width: w, height: h, heights, velocity, next } = this;
    this.force = (this.force + dt * this.forceSpeed * Math.PI / 180) % TWO_PI;
    this.angle = (this.angle + dt * this.angleSpeed * Math.PI / 180) % TWO_PI;
    const swing = Math.cos(this.force) * 0.25 + 0.2;
    const turn = Math.cos(this.angle);
    const pull = (corner: number): number => Math.cos(turn - corner * Math.PI / 4) * swing + 0.5;
    const nw = pull(1), ne = pull(3), sw = pull(7), se = pull(5);
    for (let y = 0; y < h; y++) {
      const row = y * w, up = ((y + h - 1) % h) * w, down = ((y + 1) % h) * w;
      for (let x = 0; x < w; x++) {
        const i = row + x, l = (x + w - 1) % w, r = (x + 1) % w;
        const own = heights[i];
        const v = velocity[i];
        const acceleration = nw * (heights[up + l] - own) + (heights[up + x] - own) + ne * (heights[up + r] - own)
          + (heights[row + l] - own) + (heights[row + r] - own)
          + sw * (heights[down + l] - own) + (heights[down + x] - own) + se * (heights[down + r] - own)
          - v * 0.025;
        next[i] = acceleration * 0.5 * dt * dt + v * dt + own;
        velocity[i] = v + acceleration * dt;
      }
    }
    velocity[rand(this.random, h) * w + rand(this.random, w)] += rand(this.random, 127);
    for (let i = 0; i < next.length; i++) {
      const value = next[i];
      if (value < WATER_LOW || value > WATER_HIGH) velocity[i] = 0;
      heights[i] = Math.max(WATER_LOW, Math.min(WATER_HIGH, value));
    }
  }

  /** The field at a picture's size, smoothed. */
  picture(width: number, height: number, out: Uint8Array = new Uint8Array(width * height)): Uint8Array {
    const raw = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        raw[y * width + x] = sampleHeight(this.heights, x * this.width / width, y * this.height / height, this.width, this.height);
      }
    }
    return smoothHeights(raw, width, height, out);
  }
}

/** Half of each texel and an eighth of each neighbour beside it. */
export function smoothHeights(from: Uint8Array, width: number, height: number, out: Uint8Array): Uint8Array {
  for (let y = 0; y < height; y++) {
    const row = y * width, up = ((y + height - 1) % height) * width, down = ((y + 1) % height) * width;
    for (let x = 0; x < width; x++) {
      out[row + x] = (from[row + x] >> 1) + (from[up + x] >> 3) + (from[down + x] >> 3)
        + (from[row + (x + width - 1) % width] >> 3) + (from[row + (x + 1) % width] >> 3);
    }
  }
  return out;
}

/** The arturo field: ripples that move on now and then, the picture easing from each state to the next. */
export class ArturoField {
  previous: Float32Array;
  current: Float32Array;
  private blend = 0;

  constructor(readonly width: number, readonly height: number, private readonly speed: number, private readonly random: Random = Math.random) {
    this.previous = new Float32Array(width * height);
    this.current = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dx = x / width * 2 - 1, dy = y / height * 2 - 1;
        this.current[y * width + x] = Math.sin((1 - Math.sqrt(dx * dx + dy * dy)) * Math.PI) * REST;
      }
    }
    this.build();
    this.build();
  }

  /** Move the ripples on by one state. */
  build(): void {
    const { width: w, height: h, current, previous } = this;
    const next = new Float32Array(w * h);
    const push = rand(this.random, h) * w + rand(this.random, w);
    for (let y = 0; y < h; y++) {
      const row = y * w, up = ((y + h - 1) % h) * w, down = ((y + 1) % h) * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        let value = (current[row + (x + w - 1) % w] + current[row + (x + 1) % w] + current[up + x] + current[down + x]) * 0.5 - previous[i];
        if (i === push) value += rand(this.random, 256) - 128;
        next[i] = Math.max(0, Math.min(255, value + REST)) - REST;
      }
    }
    this.previous = current;
    this.current = next;
  }

  step(): void {
    this.blend += 1.5 * FRAME * this.speed;
    if (this.blend <= 1) return;
    this.build();
    while (this.blend > 1) this.blend -= 1;
  }

  picture(width: number, height: number, out: Uint8Array = new Uint8Array(width * height)): Uint8Array {
    for (let y = 0; y < height; y++) {
      const fy = y * this.height / height;
      for (let x = 0; x < width; x++) {
        const fx = x * this.width / width;
        out[y * width + x] = sampleHeight(this.previous, fx, fy, this.width, this.height) * (1 - this.blend)
          + sampleHeight(this.current, fx, fy, this.width, this.height) * this.blend + REST;
      }
    }
    return out;
  }
}

/**
 * Bend a four-channel picture by heights: each height is a direction to read
 * the picture from, `amplitude` texels off (or, with `turn` off, how far off
 * along the diagonal).
 */
export function distortPicture(base: Uint8Array, heights: Uint8Array, width: number, height: number, amplitude: number, turn: boolean, out: Uint8Array): Uint8Array {
  const rows = new Int32Array(256), columns = new Int32Array(256);
  for (let h = 0; h < 256; h++) {
    if (turn) {
      const angle = h * TWO_PI / 256;
      rows[h] = Math.round(Math.cos(angle) * amplitude - 0.5);
      columns[h] = Math.round(Math.sin(angle) * amplitude - 0.5);
    } else {
      rows[h] = columns[h] = Math.round((h - REST) / 128 * amplitude - 0.5);
    }
  }
  const wrap = (n: number, size: number): number => ((n % size) + size) % size;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const h = heights[y * width + x];
      const i = (wrap(y + rows[h], height) * width + wrap(x + columns[h], width)) * 4;
      out[o] = base[i]; out[o + 1] = base[i + 1]; out[o + 2] = base[i + 2]; out[o + 3] = base[i + 3];
    }
  }
  return out;
}

/** Lay heights into four channels, each with its own channelscale and channeltranslate. */
export function spreadHeights(heights: Uint8Array, scale: number[], translate: number[], out: Uint8Array): Uint8Array {
  for (let c = 0; c < 4; c++) {
    const by = scale[c] ?? 1;
    const add = Math.max(0, Math.trunc((translate[c] ?? 0) * 255));
    for (let i = 0; i < heights.length; i++) out[i * 4 + c] = (by > 0 ? Math.trunc(heights[i] * by) : 0) + add;
  }
  return out;
}

/** One moving texture: its field, and the picture it shows now. */
export class ProceduralTexture {
  /** RGBA, or one height a texel when the texture is a height map. */
  readonly texels: Uint8Array;
  private readonly heights: Uint8Array;
  private readonly water: WaterField | null = null;
  private readonly arturo: ArturoField | null = null;
  /** Due from the start, so the first frame already shows the field. */
  private waited = Infinity;

  /** `base` is the texture's own picture (RGBA); `single` a one-channel texture, which shows the field itself. */
  constructor(private readonly txi: TXI, private readonly base: Uint8Array, readonly width: number, readonly height: number, readonly single = false, private readonly random: Random = Math.random) {
    this.heights = new Uint8Array(width * height);
    this.texels = single ? this.heights : new Uint8Array(width * height * 4);
    if (txi.procedureType === TXIPROCEDURETYPE.WATER) this.water = new WaterField(txi.waterWidth, txi.waterHeight, txi.forceCycleSpeed, txi.angleCycleSpeed, random);
    if (txi.procedureType === TXIPROCEDURETYPE.ARTURO) this.arturo = new ArturoField(txi.arturoWidth, txi.arturoHeight, txi.speed, random);
  }

  /** Move on by `delta` seconds; true when there is a new picture to show. */
  update(delta: number): boolean {
    if (!this.water && !this.arturo) {
      for (let i = 0; i < this.heights.length; i++) this.heights[i] = rand(this.random, 256);
    } else {
      if (!(delta > 0)) return false;
      const tick = this.water ? WATER_TICK : ARTURO_TICK;
      this.waited += delta;
      if (this.waited < tick) return false;
      // One step a frame at most: a slow frame slows the field rather than jumping it.
      this.waited = Math.min(this.waited - tick, tick) || 0;
      if (this.water) {
        this.water.step(FRAME * this.txi.speed);
        this.water.picture(this.width, this.height, this.heights);
      } else {
        this.arturo!.step();
        this.arturo!.picture(this.width, this.height, this.heights);
      }
    }
    if (this.single) return true;
    if (this.txi.distort) distortPicture(this.base, this.heights, this.width, this.height, this.txi.distortionAmplitude, this.txi.distortAngle !== 0, this.texels);
    else spreadHeights(this.heights, this.txi.channelScale, this.txi.channelTranslate, this.texels);
    return true;
  }
}

/** Whether a texture draws itself with one of the fields here (only uncompressed pictures do). */
export function isProceduralTexture(txi: TXI): boolean {
  return txi.procedureType === TXIPROCEDURETYPE.WATER || txi.procedureType === TXIPROCEDURETYPE.ARTURO || txi.procedureType === TXIPROCEDURETYPE.RANDOM;
}
