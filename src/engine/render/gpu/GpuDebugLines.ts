import { Geometry, Material, Mesh, type Node } from "@gpu";
import type { Box3, Matrix4, Sphere, Vector3 } from "@math";
import { DebugDrawChannel, type DebugDrawEntry } from "@engine/debug/DebugDraw";

/** Line segments in local space: xyz pairs, per-vertex rgb (same length) or one colour. */
export interface LineSet {
  positions: ArrayLike<number>;
  colors?: ArrayLike<number> | null;
  color: number;
  /** Local-to-world; world space without it. */
  matrix?: Matrix4 | null;
}

const SPHERE_SEGMENTS = 32;

/** Accumulates world-space line vertices (xyz + rgb) for one frame. */
export class LineBuilder {
  positions = new Float32Array(3 * 1024);
  colors = new Float32Array(3 * 1024);
  count = 0;

  reset(): void {
    this.count = 0;
  }

  vertex(x: number, y: number, z: number, r: number, g: number, b: number, m?: Matrix4 | null): void {
    if (this.count * 3 + 3 > this.positions.length) this.grow();
    const o = this.count * 3;
    if (m) {
      const e = m.elements;
      const w = e[3] * x + e[7] * y + e[11] * z + e[15] || 1;
      this.positions[o] = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w;
      this.positions[o + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w;
      this.positions[o + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) / w;
    } else {
      this.positions[o] = x;
      this.positions[o + 1] = y;
      this.positions[o + 2] = z;
    }
    this.colors[o] = r;
    this.colors[o + 1] = g;
    this.colors[o + 2] = b;
    this.count++;
  }

  segment(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: number, m?: Matrix4 | null): void {
    const [r, g, b] = rgb(color);
    this.vertex(ax, ay, az, r, g, b, m);
    this.vertex(bx, by, bz, r, g, b, m);
  }

  lines(set: LineSet): void {
    const p = set.positions, c = set.colors;
    const [r, g, b] = rgb(set.color);
    const n = Math.floor(p.length / 6) * 2;
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      if (c && c.length >= o + 3) this.vertex(p[o], p[o + 1], p[o + 2], c[o], c[o + 1], c[o + 2], set.matrix);
      else this.vertex(p[o], p[o + 1], p[o + 2], r, g, b, set.matrix);
    }
  }

  /** The twelve edges of a box. */
  box(box: Box3, color: number, m?: Matrix4 | null): void {
    if (box.isEmpty()) return;
    const a = box.min, z = box.max;
    const x0 = a.x, y0 = a.y, z0 = a.z, x1 = z.x, y1 = z.y, z1 = z.z;
    for (const [zz] of [[z0], [z1]]) {
      this.segment(x0, y0, zz, x1, y0, zz, color, m);
      this.segment(x1, y0, zz, x1, y1, zz, color, m);
      this.segment(x1, y1, zz, x0, y1, zz, color, m);
      this.segment(x0, y1, zz, x0, y0, zz, color, m);
    }
    this.segment(x0, y0, z0, x0, y0, z1, color, m);
    this.segment(x1, y0, z0, x1, y0, z1, color, m);
    this.segment(x1, y1, z0, x1, y1, z1, color, m);
    this.segment(x0, y1, z0, x0, y1, z1, color, m);
  }

  /** Three great circles of a sphere. */
  sphere(sphere: Sphere, color: number, m?: Matrix4 | null): void {
    const r = sphere.radius;
    if (!(r > 0)) return;
    const c = sphere.center;
    for (let axis = 0; axis < 3; axis++) {
      for (let i = 0; i < SPHERE_SEGMENTS; i++) {
        const a0 = (i / SPHERE_SEGMENTS) * Math.PI * 2, a1 = ((i + 1) / SPHERE_SEGMENTS) * Math.PI * 2;
        const p0 = circlePoint(axis, a0, r), p1 = circlePoint(axis, a1, r);
        this.segment(c.x + p0[0], c.y + p0[1], c.z + p0[2], c.x + p1[0], c.y + p1[1], c.z + p1[2], color, m);
      }
    }
  }

  /** A square grid of `divisions` cells across `size`, centred on the origin in the XY plane. */
  grid(size: number, divisions: number, color: number, m?: Matrix4 | null): void {
    const half = size / 2, step = size / Math.max(1, divisions);
    for (let i = 0; i <= divisions; i++) {
      const t = -half + i * step;
      this.segment(-half, t, 0, half, t, 0, color, m);
      this.segment(t, -half, 0, t, half, 0, color, m);
    }
  }

  /** A closed outline through `points`. */
  loop(points: readonly Vector3[], color: number, m?: Matrix4 | null): void {
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      this.segment(a.x, a.y, a.z, b.x, b.y, b.z, color, m);
    }
  }

  /** One DebugDraw entry. */
  entry(entry: DebugDrawEntry): void {
    const m = entry.matrix;
    switch (entry.kind) {
      case 'lines': this.lines({ positions: entry.positions, colors: entry.colors, color: entry.color, matrix: m }); break;
      case 'box': this.box(entry.box, entry.color, m); break;
      case 'sphere': this.sphere(entry.sphere, entry.color, m); break;
      case 'polygon': if (entry.points.length > 1) this.loop(entry.points, entry.color, m); break;
    }
  }

  private grow(): void {
    const positions = new Float32Array(this.positions.length * 2);
    positions.set(this.positions);
    this.positions = positions;
    const colors = new Float32Array(this.colors.length * 2);
    colors.set(this.colors);
    this.colors = colors;
  }
}

function circlePoint(axis: number, angle: number, r: number): [number, number, number] {
  const u = Math.cos(angle) * r, v = Math.sin(angle) * r;
  return axis === 0 ? [u, v, 0] : axis === 1 ? [u, 0, v] : [0, u, v];
}

function rgb(hex: number): [number, number, number] {
  return [((hex >> 16) & 0xff) / 255, ((hex >> 8) & 0xff) / 255, (hex & 0xff) / 255];
}

/** Whether a DebugDraw channel is shown, from the engine's debug toggles. */
export type DebugChannelFilter = (channel: DebugDrawChannel) => boolean;

/**
 * Debug and editor lines drawn natively: every visible line set gathered
 * into one world-space line list each frame, depth tested against the scene.
 */
export class GpuDebugLines {
  readonly builder = new LineBuilder();
  readonly mesh: Mesh;
  private readonly geometry = new Geometry();
  private capacity = 0;

  constructor(parent: Node) {
    const material = new Material();
    material.name = 'debug-lines';
    material.shader = 'basic';
    material.constants.USE_LIGHTING = false;
    material.depthWrite = false;
    material.side = 'double';
    this.geometry.name = 'debug-lines';
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.name = 'debug-lines';
    this.mesh.topology = 'line-list';
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** Start a frame's lines. */
  begin(): LineBuilder {
    this.builder.reset();
    return this.builder;
  }

  /** Add the DebugDraw store's visible entries on shown channels. */
  addDebugDraw(entries: Iterable<DebugDrawEntry>, shown: DebugChannelFilter): void {
    for (const entry of entries) {
      if (entry.visible && shown(entry.channel)) this.builder.entry(entry);
    }
  }

  /** Upload the frame's lines. */
  end(): void {
    const b = this.builder, g = this.geometry;
    this.mesh.visible = b.count > 1;
    if (!this.mesh.visible) return;
    if (this.capacity !== b.positions.length) {
      this.capacity = b.positions.length;
      g.setAttribute('position', b.positions, 3);
      g.setAttribute('color', b.colors, 3);
    } else {
      g.markDataChanged();
    }
    g.drawRange.start = 0;
    g.drawRange.count = b.count - (b.count % 2);
  }

  dispose(): void {
    this.mesh.parent?.remove(this.mesh);
  }
}

export { DebugDrawChannel };
