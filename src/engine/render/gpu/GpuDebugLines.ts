import { Geometry, Material, Mesh, type Node } from "@gpu";
import type { Box3, Sphere, Vector3 } from "@math";

/** Any column-major 4×4 matrix (ours or an editor camera's). */
export interface MatrixLike {
  elements: ArrayLike<number>;
}
type Matrix4 = MatrixLike;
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

type Vec3Like = { x: number; y: number; z: number };

/** An editor transform handle: where it sits, how it turns and what it edits. */
export interface TransformGizmo {
  position: Vec3Like;
  /** Handle orientation (local space); world axes without it. */
  quaternion?: { x: number; y: number; z: number; w: number } | null;
  mode: 'translate' | 'rotate' | 'scale';
  /** The handle under the cursor or being dragged ('X', 'XY', 'E', ...), drawn highlighted. */
  axis?: string | null;
  /** Axes left off the handle (false hides one). */
  show?: { x?: boolean; y?: boolean; z?: boolean };
}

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

  /**
   * A square grid of `divisions` cells across `size`, centred on the origin
   * in the XY plane; the lines through the origin take `centerColor`.
   */
  grid(size: number, divisions: number, color: number, m?: Matrix4 | null, centerColor = color): void {
    const half = size / 2, step = size / Math.max(1, divisions);
    for (let i = 0; i <= divisions; i++) {
      const t = -half + i * step;
      const c = Math.abs(t) < step * 1e-3 ? centerColor : color;
      this.segment(-half, t, 0, half, t, 0, c, m);
      this.segment(t, -half, 0, t, half, 0, c, m);
    }
  }

  /** An arrow from `origin` along unit `dir`: a shaft and a four-line head a fifth of its length. */
  arrow(origin: Vec3Like, dir: Vec3Like, length: number, color: number): void {
    const tip = [origin.x + dir.x * length, origin.y + dir.y * length, origin.z + dir.z * length];
    this.segment(origin.x, origin.y, origin.z, tip[0], tip[1], tip[2], color);
    const head = length * 0.2, radius = head * 0.4;
    // Any two axes perpendicular to dir.
    const ref = Math.abs(dir.z) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let u = [dir.y * ref[2] - dir.z * ref[1], dir.z * ref[0] - dir.x * ref[2], dir.x * ref[1] - dir.y * ref[0]];
    const ul = Math.hypot(u[0], u[1], u[2]) || 1;
    u = u.map((x) => x / ul);
    const v = [dir.y * u[2] - dir.z * u[1], dir.z * u[0] - dir.x * u[2], dir.x * u[1] - dir.y * u[0]];
    const base = [tip[0] - dir.x * head, tip[1] - dir.y * head, tip[2] - dir.z * head];
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      this.segment(tip[0], tip[1], tip[2], base[0] + (u[0] * a + v[0] * b) * radius, base[1] + (u[1] * a + v[1] * b) * radius, base[2] + (u[2] * a + v[2] * b) * radius, color);
    }
  }

  /**
   * A camera's view volume: near and far rectangles, their joining edges and
   * a cone from the eye to the near corners. `clipToWorld` maps clip space to
   * world (world × inverse projection); `nearZ`/`farZ` are its clip depths
   * (-1/1 for GL-style projections).
   */
  frustum(clipToWorld: MatrixLike, eye: { x: number; y: number; z: number }, color: number, coneColor = color, nearZ = -1, farZ = 1): void {
    const m = clipToWorld;
    const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const z of [nearZ, farZ]) {
      for (let i = 0; i < 4; i++) {
        const a = corners[i], b = corners[(i + 1) % 4];
        this.segment(a[0], a[1], z, b[0], b[1], z, color, m);
      }
    }
    for (const [x, y] of corners) this.segment(x, y, nearZ, x, y, farZ, color, m);
    const [r, g, b] = rgb(coneColor);
    for (const [x, y] of corners) {
      this.vertex(eye.x, eye.y, eye.z, r, g, b);
      this.vertex(x, y, nearZ, r, g, b, m);
    }
  }

  /**
   * An orientation gizmo: world X, Y and Z axes from `center`, `size` long,
   * each ending in a ring facing the viewer (`right`/`up` are the view's axes).
   */
  axes(center: Vector3, size: number, right: Vector3, up: Vector3): void {
    const dirs: [number, number, number, number][] = [[1, 0, 0, AXIS_COLORS[0]], [0, 1, 0, AXIS_COLORS[1]], [0, 0, 1, AXIS_COLORS[2]]];
    const ring = size * 0.18;
    for (const [dx, dy, dz, color] of dirs) {
      const ex = center.x + dx * size, ey = center.y + dy * size, ez = center.z + dz * size;
      this.segment(center.x, center.y, center.z, ex, ey, ez, color);
      this.ring(ex, ey, ez, ring, right, up, color);
      this.ring(center.x - dx * size, center.y - dy * size, center.z - dz * size, ring * 0.8, right, up, dim(color));
    }
  }

  /**
   * A transform handle `unit` world units across its unit shape: translate
   * axes with arrowheads at both ends and plane squares, rotate rings with a
   * view-facing outer ring, or scale axes ending in boxes.
   */
  transformGizmo(g: TransformGizmo, unit: number, right: Vector3, up: Vector3): void {
    const c = g.position, q = g.quaternion;
    const axes = [rotateByQuat(1, 0, 0, q), rotateByQuat(0, 1, 0, q), rotateByQuat(0, 0, 1, q)];
    const names = ['X', 'Y', 'Z'];
    const hot = (name: string): boolean => !!g.axis && g.axis === name;
    const colorOf = (i: number, name = names[i]): number => (hot(name) ? HIGHLIGHT : GIZMO_COLORS[i]);
    const at = (a: number[], t: number): [number, number, number] => [c.x + a[0] * t * unit, c.y + a[1] * t * unit, c.z + a[2] * t * unit];
    const line = (p: number[], q2: number[], color: number): void => this.segment(p[0], p[1], p[2], q2[0], q2[1], q2[2], color);
    const view = [right, up].map((v) => [v.x, v.y, v.z]);
    const shown = [g.show?.x !== false, g.show?.y !== false, g.show?.z !== false];
    if (g.mode === 'rotate') {
      for (let i = 0; i < 3; i++) {
        if (!shown[i]) continue;
        const u = axes[(i + 1) % 3], v = axes[(i + 2) % 3];
        this.circle(c, u, v, 0.5 * unit, colorOf(i), 48);
      }
      // Same rule as the pick shapes: no view ring while any axis is locked.
      if (shown[0] && shown[1] && shown[2]) {
        this.circle(c, view[0], view[1], 0.75 * unit, hot('E') ? HIGHLIGHT : 0x808000, 48);
      }
      return;
    }
    for (let i = 0; i < 3; i++) {
      if (!shown[i]) continue;
      const a = axes[i], color = colorOf(i);
      line(at(a, 0), at(a, 0.5), color);
      const u = axes[(i + 1) % 3], v = axes[(i + 2) % 3];
      for (const sign of g.mode === 'translate' ? [1, -1] : [1]) {
        const tip = at(a, sign * 0.6);
        const base = at(a, sign * 0.5);
        if (g.mode === 'translate') {
          // Four-sided cone, 0.1 long and 0.04 across.
          for (let k = 0; k < 4; k++) {
            const ang = (k / 4) * Math.PI * 2;
            const off = [0, 1, 2].map((j) => (u[j] * Math.cos(ang) + v[j] * Math.sin(ang)) * 0.04 * unit);
            line(tip, [base[0] + off[0], base[1] + off[1], base[2] + off[2]], color);
          }
        } else {
          const center = at(a, 0.54);
          this.cube(center, u, v, a, 0.04 * unit, color);
        }
      }
    }
    if (g.mode === 'translate') {
      // Plane squares, 0.15 across at (0.15, 0.15), coloured by the axis they hold fixed.
      const planes: [number, number, number, string][] = [[0, 1, 2, 'XY'], [1, 2, 0, 'YZ'], [0, 2, 1, 'XZ']];
      for (const [i, j, k, name] of planes) {
        if (!shown[i] || !shown[j]) continue;
        const color = hot(name) ? HIGHLIGHT : GIZMO_COLORS[k];
        const corner = (s0: number, s1: number): number[] => {
          const p0 = at(axes[i], s0), d = axes[j];
          return [p0[0] + d[0] * s1 * unit, p0[1] + d[1] * s1 * unit, p0[2] + d[2] * s1 * unit];
        };
        const pts = [corner(0.075, 0.075), corner(0.225, 0.075), corner(0.225, 0.225), corner(0.075, 0.225)];
        for (let n = 0; n < 4; n++) line(pts[n], pts[(n + 1) % 4], color);
      }
    }
  }

  private circle(c: Vec3Like, u: number[], v: number[], radius: number, color: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const p = (a: number): number[] => [0, 1, 2].map((j) => [c.x, c.y, c.z][j] + (u[j] * Math.cos(a) + v[j] * Math.sin(a)) * radius);
      const p0 = p(a0), p1 = p(a1);
      this.segment(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], color);
    }
  }

  /** A cube `half` across each way along the axes u, v, w. */
  private cube(center: number[], u: number[], v: number[], w: number[], half: number, color: number): void {
    const corner = (a: number, b: number, d: number): number[] => [0, 1, 2].map((j) => center[j] + (u[j] * a + v[j] * b + w[j] * d) * half);
    const signs = [-1, 1];
    for (const a of signs) for (const b of signs) {
      const p = corner(a, b, -1), q2 = corner(a, b, 1);
      this.segment(p[0], p[1], p[2], q2[0], q2[1], q2[2], color);
      const r0 = corner(a, -1, b), r1 = corner(a, 1, b);
      this.segment(r0[0], r0[1], r0[2], r1[0], r1[1], r1[2], color);
      const s0 = corner(-1, a, b), s1 = corner(1, a, b);
      this.segment(s0[0], s0[1], s0[2], s1[0], s1[1], s1[2], color);
    }
  }

  private ring(cx: number, cy: number, cz: number, radius: number, right: Vector3, up: Vector3, color: number): void {
    const n = 16;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const c0 = Math.cos(a0) * radius, s0 = Math.sin(a0) * radius, c1 = Math.cos(a1) * radius, s1 = Math.sin(a1) * radius;
      this.segment(
        cx + right.x * c0 + up.x * s0, cy + right.y * c0 + up.y * s0, cz + right.z * c0 + up.z * s0,
        cx + right.x * c1 + up.x * s1, cy + right.y * c1 + up.y * s1, cz + right.z * c1 + up.z * s1,
        color,
      );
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

/** X, Y and Z: red, green, blue. */
const AXIS_COLORS = [0xff3653, 0x8adb00, 0x2c8fff] as const;

/** Transform handle axes, and the highlight for the handle under the cursor. */
const GIZMO_COLORS = [0xff0000, 0x00ff00, 0x0000ff] as const;
const HIGHLIGHT = 0xffff00;

/** Rotate (x, y, z) by a unit quaternion. */
function rotateByQuat(x: number, y: number, z: number, q?: { x: number; y: number; z: number; w: number } | null): number[] {
  if (!q) return [x, y, z];
  const ix = q.w * x + q.y * z - q.z * y, iy = q.w * y + q.z * x - q.x * z, iz = q.w * z + q.x * y - q.y * x, iw = -q.x * x - q.y * y - q.z * z;
  return [ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y, iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z, iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x];
}

function dim(hex: number): number {
  const [r, g, b] = rgb(hex);
  return (Math.round(r * 110) << 16) | (Math.round(g * 110) << 8) | Math.round(b * 110);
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

  /** `overlay`: drawn over the scene (renderer overlay pass), never hidden by it. */
  constructor(parent: Node, options: { overlay?: boolean } = {}) {
    const material = new Material();
    material.name = 'debug-lines';
    material.shader = 'basic';
    material.constants.USE_LIGHTING = false;
    // World lines write depth so transparent draws behind them (a skybox
    // drawn after the opaque pass) do not paint over them.
    material.depthWrite = !options.overlay;
    material.side = 'double';
    this.geometry.name = 'debug-lines';
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.name = 'debug-lines';
    this.mesh.topology = 'line-list';
    this.mesh.visible = false;
    this.mesh.overlay = !!options.overlay;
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
