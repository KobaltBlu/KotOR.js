import type { Vector3 } from "@math";
import { Vector3 as Vec3 } from "@math";
import { Texture, TextureUsage } from "@gpu";
import { toHalf } from "@engine/render/gpu/halfFloat";

/** Cells across the window; the wind differs from metre to metre, so a cell is one. */
export const GRASS_LEAN_SIZE = 32;
/** Only grass this close to the camera moves. */
export const GRASS_LEAN_REACH = 15;

/** The wind grass leans in (WindManager satisfies it). */
export interface GrassWind {
  readonly blowing: boolean;
  getGlobalWindNoPoint(position: Vector3, scale: number): Vector3;
  getGlobalWindCapScale(): number;
  getGlobalPointWind(position: Vector3): Vector3;
}

const _at = new Vec3();

/**
 * How far the tops of the blades around the camera are pushed over, in metres.
 * They follow the wind where they stand like a slow spring, faster the taller
 * the grass; without wind they come to rest. A window of metre cells that
 * wraps as the camera moves, read by the grass shader.
 */
export class GpuGrassLean {
  readonly texture: Texture;
  readonly lean = new Float32Array(GRASS_LEAN_SIZE * GRASS_LEAN_SIZE * 2);
  private readonly owner = new Int32Array(GRASS_LEAN_SIZE * GRASS_LEAN_SIZE * 2).fill(0x7fffffff);
  private readonly texels = new Uint16Array(GRASS_LEAN_SIZE * GRASS_LEAN_SIZE * 4);
  private still = true;

  constructor(readonly device: GPUDevice) {
    this.texture = new Texture(device, {
      label: 'grass-lean',
      size: [GRASS_LEAN_SIZE, GRASS_LEAN_SIZE],
      format: 'rgba16float',
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
    });
    this.upload();
  }

  update(wind: GrassWind | null | undefined, camera: { x: number; y: number; z: number }, quadSize: number, delta: number): void {
    if (this.still && !wind?.blowing) return;
    const n = GRASS_LEAN_SIZE;
    const step = Math.min(1, quadSize * Math.min(0.1, Math.max(0, delta)));
    const cap = wind?.getGlobalWindCapScale() ?? 1;
    const x0 = Math.floor(camera.x) - n / 2;
    const y0 = Math.floor(camera.y) - n / 2;
    let largest = 0;
    for (let cy = y0; cy < y0 + n; cy++) {
      for (let cx = x0; cx < x0 + n; cx++) {
        const slot = (wrap(cy) * n + wrap(cx)) * 2;
        if (this.owner[slot] !== cx || this.owner[slot + 1] !== cy) {
          this.owner[slot] = cx;
          this.owner[slot + 1] = cy;
          this.lean[slot] = this.lean[slot + 1] = 0;
        }
        const dx = cx + 0.5 - camera.x, dy = cy + 0.5 - camera.y;
        if (step > 0 && dx * dx + dy * dy < GRASS_LEAN_REACH * GRASS_LEAN_REACH) {
          let wx = 0, wy = 0;
          if (wind?.blowing) {
            _at.set(cx + 0.5, cy + 0.5, camera.z);
            const blow = wind.getGlobalWindNoPoint(_at, 1);
            wx = blow.x * cap;
            wy = blow.y * cap;
            const point = wind.getGlobalPointWind(_at);
            wx += point.x;
            wy += point.y;
          }
          this.lean[slot] += (wx - this.lean[slot]) * step;
          this.lean[slot + 1] += (wy - this.lean[slot + 1]) * step;
        }
        largest = Math.max(largest, Math.abs(this.lean[slot]), Math.abs(this.lean[slot + 1]));
      }
    }
    this.still = largest < 1e-4;
    if (this.still) this.lean.fill(0);
    this.upload();
  }

  private upload(): void {
    const n = GRASS_LEAN_SIZE;
    for (let i = 0; i < n * n; i++) {
      this.texels[i * 4] = toHalf(this.lean[i * 2]);
      this.texels[i * 4 + 1] = toHalf(this.lean[i * 2 + 1]);
    }
    this.device.queue.writeTexture({ texture: this.texture.handle }, this.texels, { bytesPerRow: n * 8 }, [n, n]);
  }

  dispose(): void {
    this.texture.dispose();
  }
}

function wrap(cell: number): number {
  return ((cell % GRASS_LEAN_SIZE) + GRASS_LEAN_SIZE) % GRASS_LEAN_SIZE;
}
