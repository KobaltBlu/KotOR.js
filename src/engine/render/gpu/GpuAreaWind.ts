import { BufferUsage, ShaderStage } from "@gpu";

/** Gusts the particle simulation reads at once (the rest are ignored). */
export const MAX_POINT_WINDS = 16;
/** Cells of the wind's noise grid. */
export const WIND_NOISE_CELLS = 256;
const STRENGTHS = 4 + MAX_POINT_WINDS * 4;
const GLOBAL = STRENGTHS + MAX_POINT_WINDS * 4;
const NOISE = GLOBAL + 4;
/**
 * (gust count, turn, tilt, 0), then MAX_POINT_WINDS x (centre.xyz + radius),
 * MAX_POINT_WINDS x (strength, 0, 0, 0), the wind itself (xyz, 0) and its
 * noise grid.
 */
export const AREA_WIND_FLOATS = NOISE + WIND_NOISE_CELLS;

/** A short radial gust (an explosion's blast) pushing outwards from its centre. */
export interface PointWindSource {
  position: { x: number; y: number; z: number };
  radius: number;
  strength: number;
}

/** The area's wind as the simulation needs it. */
export interface AreaWindField {
  /** Metres a second. */
  globalWind: { x: number; y: number; z: number };
  /** Radians the wind turns about the vertical (x) and tilts (y) through, end to end. */
  windMaxDeviation: { x: number; y: number };
  pointSourceWinds: readonly PointWindSource[];
  readonly blowing: boolean;
  /** The present noise grid into `out` from `offset`. */
  writeNoise(out: Float32Array, offset: number): void;
}

/** Pack the wind for the simulation; returns how many gusts were packed. */
export function packAreaWind(field: AreaWindField, out: Float32Array): number {
  const sources = field.pointSourceWinds;
  const count = Math.min(sources.length, MAX_POINT_WINDS);
  out.fill(0);
  out[0] = count; out[1] = field.windMaxDeviation.x; out[2] = field.windMaxDeviation.y;
  for (let i = 0; i < count; i++) {
    const s = sources[i];
    const o = 4 + i * 4;
    out[o] = s.position.x; out[o + 1] = s.position.y; out[o + 2] = s.position.z; out[o + 3] = s.radius;
    out[STRENGTHS + i * 4] = s.strength;
  }
  out[GLOBAL] = field.globalWind.x; out[GLOBAL + 1] = field.globalWind.y; out[GLOBAL + 2] = field.globalWind.z;
  field.writeNoise(out, NOISE);
  return count;
}

/**
 * The frame's wind as a uniform buffer, bound as group 2 of the particle
 * simulation: the area wind with its noise, and the point-source gusts that
 * push away from their centres inside their radius (a cube, Chebyshev
 * distance), falling off linearly to the edge.
 */
export class GpuAreaWind {
  readonly layout: GPUBindGroupLayout;
  readonly group: GPUBindGroup;
  private readonly buffer: GPUBuffer;
  private readonly data = new Float32Array(AREA_WIND_FLOATS);

  constructor(private readonly device: GPUDevice) {
    this.layout = device.createBindGroupLayout({
      label: 'odyssey-area-wind',
      entries: [{ binding: 0, visibility: ShaderStage.COMPUTE, buffer: { type: 'uniform' } }],
    });
    this.buffer = device.createBuffer({ label: 'odyssey-area-wind', size: AREA_WIND_FLOATS * 4, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.group = device.createBindGroup({ label: 'odyssey-area-wind', layout: this.layout, entries: [{ binding: 0, resource: { buffer: this.buffer } }] });
    device.queue.writeBuffer(this.buffer, 0, this.data);
  }

  /** Emitters only read the buffer while the wind blows. */
  update(field: AreaWindField): void {
    if (!field.blowing) return;
    packAreaWind(field, this.data);
    this.device.queue.writeBuffer(this.buffer, 0, this.data);
  }

  dispose(): void {
    this.buffer.destroy();
  }
}
