import { BufferUsage, ShaderStage } from "@gpu";

/** Gusts the particle simulation reads at once (the rest are ignored). */
export const MAX_POINT_WINDS = 16;
/** count vec4, then MAX_POINT_WINDS × (centre.xyz + radius), then MAX_POINT_WINDS × (strength, 0, 0, 0). */
export const POINT_WIND_FLOATS = 4 + MAX_POINT_WINDS * 8;

/** A short radial gust (an explosion's blast) pushing outwards from its centre. */
export interface PointWindSource {
  position: { x: number; y: number; z: number };
  radius: number;
  strength: number;
}

/** Pack gusts for the simulation; returns how many were packed. */
export function packPointWinds(sources: readonly PointWindSource[], out: Float32Array): number {
  const count = Math.min(sources.length, MAX_POINT_WINDS);
  out.fill(0);
  out[0] = count;
  for (let i = 0; i < count; i++) {
    const s = sources[i];
    const o = 4 + i * 4;
    out[o] = s.position.x; out[o + 1] = s.position.y; out[o + 2] = s.position.z; out[o + 3] = s.radius;
    out[4 + MAX_POINT_WINDS * 4 + i * 4] = s.strength;
  }
  return count;
}

/**
 * The frame's point-source gusts as a uniform buffer, bound as group 2 of
 * the particle simulation. Wind-affected particles are pushed away from each
 * centre inside its radius (a cube, Chebyshev distance), falling off
 * linearly to the edge.
 */
export class GpuPointWind {
  readonly layout: GPUBindGroupLayout;
  readonly group: GPUBindGroup;
  /** Gusts packed by the last update. */
  count = 0;
  private readonly buffer: GPUBuffer;
  private readonly data = new Float32Array(POINT_WIND_FLOATS);

  constructor(private readonly device: GPUDevice) {
    this.layout = device.createBindGroupLayout({
      label: 'odyssey-point-wind',
      entries: [{ binding: 0, visibility: ShaderStage.COMPUTE, buffer: { type: 'uniform' } }],
    });
    this.buffer = device.createBuffer({ label: 'odyssey-point-wind', size: POINT_WIND_FLOATS * 4, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.group = device.createBindGroup({ label: 'odyssey-point-wind', layout: this.layout, entries: [{ binding: 0, resource: { buffer: this.buffer } }] });
    device.queue.writeBuffer(this.buffer, 0, this.data);
  }

  update(sources: readonly PointWindSource[]): void {
    const count = packPointWinds(sources, this.data);
    if (count === 0 && this.count === 0) return;
    this.count = count;
    this.device.queue.writeBuffer(this.buffer, 0, this.data);
  }

  dispose(): void {
    this.buffer.destroy();
  }
}
