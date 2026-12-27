import { Vector2, Vector3 } from "@math";
import { ODYSSEY_AREA_WIND_DIRECTION } from "@engine/render/odyssey/windPowerContext";

const WIND_GRID_SIZE = 16;
const WIND_GRID_CELLS = WIND_GRID_SIZE * WIND_GRID_SIZE;
const MAX_POINT_SOURCES = 16;
const NOISE_PERIOD = 2.0;
const DEG2RAD = Math.PI / 180;
/**
 * The original games push by a gust's full strength every frame, however
 * long the frame. Here it is what they do at this many frames a second.
 */
const GUST_FRAME_RATE = 60;

/** The wind of the player walking by. */
const WALKER_WIND_RADIUS = 1.2;
const WALKER_WIND_STRENGTH = 2.5;

export interface PointSourceWind {
  position: Vector3;
  radius: number;
  time: number;
  strength: number;
  /** Stirred by the player walking, not by a blast. */
  walker?: boolean;
}

/**
 * Per-scene Odyssey wind simulation: global vector, 16×16 turbulence grids,
 * and point-source gusts. The WebGPU renderer samples it for dangly meshes,
 * grass and particles.
 */
export class WindManager {
  static MAX_POINT_SOURCES = MAX_POINT_SOURCES;
  static WIND_GRID_SIZE = WIND_GRID_SIZE;

  context: any;

  windLevel = 0;
  globalWind = new Vector3();
  windDelta = new Vector3();
  windMaxDeviation = new Vector2();

  noiseField0 = new Float32Array(WIND_GRID_CELLS);
  noiseField1 = new Float32Array(WIND_GRID_CELLS);
  currentNoiseField: Float32Array;
  nextNoiseField: Float32Array;

  noiseTimer = 0;
  noisePeriod = NOISE_PERIOD;
  noiseAlpha = 0;

  pointSourceWinds: PointSourceWind[] = [];

  private _scratchPos = new Vector3();
  private _scratchWind = new Vector3();

  constructor() {
    this.currentNoiseField = this.noiseField0;
    this.nextNoiseField = this.noiseField1;


    this.fillNoiseField(this.noiseField0);
    this.fillNoiseField(this.noiseField1);
  }

  init(context: any): void {
    this.context = context;
    this.clear();
  }

  clear(): void {
    this.windLevel = 0;
    this.globalWind.set(0, 0, 0);
    this.windDelta.set(0, 0, 0);
    this.windMaxDeviation.set(0, 0);
    this.noiseTimer = 0;
    this.noiseAlpha = 0;
    this.pointSourceWinds.length = 0;
    this.fillNoiseField(this.noiseField0);
    this.fillNoiseField(this.noiseField1);
  }

  /** Nested block refinement on a 16×16 turbulence grid. */
  fillNoiseField(grid: Float32Array): void {
    grid.fill(0);

    let step = WIND_GRID_SIZE;
    while (step >= 1) {
      const denom = 500 / (WIND_GRID_SIZE / step);
      for (let y0 = 0; y0 < WIND_GRID_SIZE; y0 += step) {
        for (let x0 = 0; x0 < WIND_GRID_SIZE; x0 += step) {
          const amount = (Math.floor(Math.random() * denom)) * 0.001;
          for (let y = y0; y < y0 + step && y < WIND_GRID_SIZE; y++) {
            for (let x = x0; x < x0 + step && x < WIND_GRID_SIZE; x++) {
              grid[y * WIND_GRID_SIZE + x] += amount;
            }
          }
        }
      }
      step = Math.floor(step / 2);
    }
  }

  applyWindLevel(level: number): void {
    const dir = ODYSSEY_AREA_WIND_DIRECTION.clone().normalize();
    let scale = 0;
    let freqDeg = 0;
    let magDeg = 0;

    switch (level) {
      case 0:
        scale = 0;
        freqDeg = 0;
        magDeg = 0;
        break;
      case 1:
        scale = 1.0;
        freqDeg = 100;
        magDeg = 3;
        break;
      case 2:
        scale = 2.0;
        freqDeg = 150;
        magDeg = 5;
        break;
      default:
        return;
    }

    this.windLevel = level;
    this.globalWind.copy(dir).multiplyScalar(scale);
    this.windMaxDeviation.set(freqDeg * DEG2RAD, magDeg * DEG2RAD);
  }

  addPointSourceWind(
    position: Vector3,
    radius: number,
    time: number,
    strength: number
  ): void {
    if (radius <= 0 || time <= 0) return;

    this.pointSourceWinds.push({
      position: position.clone(),
      radius,
      time,
      strength,
    });
  }

  update(delta: number): void {
    this.updateTimer(delta);
  }

  private readonly walkerPosition = new Vector3();

  /** The player pushes the air aside: for longer the farther they moved since the last frame. */
  stirAt(position: Vector3): void {
    const moved = Math.min(1, position.distanceTo(this.walkerPosition));
    this.walkerPosition.copy(position);
    this.addPointSourceWind(position, WALKER_WIND_RADIUS, moved, WALKER_WIND_STRENGTH);
    if(moved > 0) this.pointSourceWinds[this.pointSourceWinds.length - 1].walker = true;
  }

  private updateTimer(elapsed: number): void {
    this.noiseTimer += elapsed;
    if (this.noiseTimer > this.noisePeriod) {
      const tmp = this.currentNoiseField;
      this.currentNoiseField = this.nextNoiseField;
      this.nextNoiseField = tmp;
      this.fillNoiseField(this.nextNoiseField);
      this.noiseTimer = 0;
      }

    this.noiseAlpha = this.noiseTimer / this.noisePeriod;

    this.windDelta.x = elapsed * this.globalWind.x;
    this.windDelta.y = elapsed * this.globalWind.y;
    this.windDelta.z = elapsed * this.globalWind.z;

    for (let i = this.pointSourceWinds.length - 1; i >= 0; i--) {
      this.pointSourceWinds[i].time -= elapsed;
      if (this.pointSourceWinds[i].time < 0) {
        this.pointSourceWinds.splice(i, 1);
      }
    }
  }

  private noiseIndex(coord: number): number {
    return Math.abs(Math.trunc(coord) * 4) % WIND_GRID_SIZE;
  }

  private sampleBlendedNoise(x: number, y: number): number {
    const ix = this.noiseIndex(x);
    const iy = this.noiseIndex(y);
    const idx = ix * WIND_GRID_SIZE + iy;
    const current = this.currentNoiseField[idx];
    const next = this.nextNoiseField[idx];
    return current + (next - current) * this.noiseAlpha;
  }

  private applyDeviation(base: Vector3, worldX: number, worldY: number, noise: number): Vector3 {
    let horizontalDev = 0;
    if (this.windMaxDeviation.x !== 0) {
      horizontalDev = ((noise * 2) * this.windMaxDeviation.x - this.windMaxDeviation.x) * 0.5;
    }

    let verticalDev = 0;
    if (this.windMaxDeviation.y !== 0) {
      const noiseV = this.sampleBlendedNoise(worldY, worldX);
      verticalDev = ((noiseV * 2) * this.windMaxDeviation.y - this.windMaxDeviation.y) * 0.5;
    }

    return this.rotateVectorByTrigLookup(base, horizontalDev, verticalDev);
  }

  /** Turn about the vertical by `horizontalDev` and tilt by `verticalDev`, in steps of a 32nd of a circle. */
  private rotateVectorByTrigLookup(v: Vector3, horizontalDev: number, verticalDev: number): Vector3 {
    const step = Math.PI / 16;
    const hIdx = Math.round(horizontalDev / step) & 31;
    const vIdx = Math.round(verticalDev / step) & 31;
    const hc = Math.cos(hIdx * step);
    const hs = Math.sin(hIdx * step);
    const vc = Math.cos(vIdx * step);
    const vs = Math.sin(vIdx * step);

    const qw = vc * hc;
    const qx = vs * hc;
    const qy = vs * hs;
    const qz = vc * hs;

    const u = new Vector3(qx, qy, qz);
    const result = new Vector3();
    const dotUV = u.dot(v);
    const dotUU = u.dot(u);
    result.copy(u).multiplyScalar(2 * dotUV);
    result.addScaledVector(v, qw * qw - dotUU);
    result.add(new Vector3().crossVectors(u, v).multiplyScalar(2 * qw));
    return result;
  }

  pointSourceWindVector(position: Vector3): Vector3 {
    const result = new Vector3();
    for (const src of this.pointSourceWinds) {
      const delta = this._scratchPos.copy(position).sub(src.position);
      const d = Math.max(Math.abs(delta.x), Math.abs(delta.y), Math.abs(delta.z));
      if (d < src.radius) {
        const len = delta.length();
        if (len > 1e-8) {
          const falloff = ((src.radius - d) / src.radius) * src.strength;
          result.addScaledVector(delta, falloff / len);
        }
      }
    }
    return result;
  }

  getGlobalWindNoPoint(position: Vector3, scale: number): Vector3 {
    if (this.globalWind.lengthSq() < 1e-12) {
      return new Vector3();
    }

    const noise = this.sampleBlendedNoise(position.x, position.y);
    this._scratchWind.copy(this.globalWind).multiplyScalar(scale * noise);
    return this.applyDeviation(this._scratchWind, position.x, position.y, noise);
  }

  /** Cap sampled wind magnitude when |globalWind| > 5. */
  getGlobalWindCapScale(): number {
    const mag = this.globalWind.length();
    return mag > 5.0 ? 5.0 / mag : 1.0;
  }

  /** Any wind at all: the area's, or a gust. */
  get blowing(): boolean {
    return this.globalWind.lengthSq() > 0 || this.pointSourceWinds.length > 0;
  }

  /** The present noise grid, blended between the last one and the next. */
  writeNoise(out: Float32Array, offset = 0): void {
    for (let i = 0; i < WIND_GRID_CELLS; i++) {
      out[offset + i] = this.currentNoiseField[i] + (this.nextNoiseField[i] - this.currentNoiseField[i]) * this.noiseAlpha;
    }
  }

  /** How far the wind and gusts carry something at `position` in `scale` seconds. */
  getGlobalWind(position: Vector3, scale: number): Vector3 {
    const noise = this.sampleBlendedNoise(position.x, position.y);
    this._scratchWind.copy(this.globalWind).multiplyScalar(scale * noise);
    this._scratchWind.addScaledVector(this.pointSourceWindVector(position), scale * GUST_FRAME_RATE);

    if (this._scratchWind.lengthSq() < 1e-12 && this.globalWind.lengthSq() < 1e-12) {
      return new Vector3();
    }

    return this.applyDeviation(this._scratchWind, position.x, position.y, noise);
  }

  getGlobalPointWind(position: Vector3, _scale?: number): Vector3 {
    return this.pointSourceWindVector(position);
  }

  private static _instance: WindManager | null = null;

  /** Called from GameState when the manager instance is created. */
  static setInstance(manager: WindManager): void {
    WindManager._instance = manager;
  }
}
