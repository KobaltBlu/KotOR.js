/**
 * The transform handle's size and the shapes a pointer can grab, shared by
 * the GPU drawing (GpuDebugLines.transformGizmo) and the editor's input so
 * what is hit is exactly what is drawn.
 */

type Vec3 = [number, number, number];
type QuatLike = { x: number; y: number; z: number; w: number } | null | undefined;

/** Screen pixels per unit of handle shape at size 1 (a move arm is 0.6 units, so about 100 px). */
export const GIZMO_UNIT_PIXELS = 170;

/**
 * World units per unit of handle shape, so the handle is the same number of
 * pixels on screen whatever the camera's distance, field of view or the
 * viewport's size. `depth` is the handle's distance along the view direction
 * and `viewportHeight` the viewport's height in CSS pixels.
 */
export function transformGizmoUnit(depth: number, fovDegrees: number, viewportHeight: number, size: number): number {
  const worldPerPixel = (2 * Math.max(depth, 1e-4) * Math.tan((fovDegrees * Math.PI) / 360)) / Math.max(viewportHeight, 1);
  return worldPerPixel * GIZMO_UNIT_PIXELS * size;
}

/** A grabbable part: polyline points (pairs form segments), or a closed area for plane squares. */
export interface GizmoPickShape {
  axis: string;
  segments: Vec3[];
  area?: Vec3[];
}

function rotate(x: number, y: number, z: number, q: QuatLike): Vec3 {
  if (!q) return [x, y, z];
  // v' = v + 2w(q×v) + 2 q×(q×v)
  const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
  return [x + q.w * tx + (q.y * tz - q.z * ty), y + q.w * ty + (q.z * tx - q.x * tz), z + q.w * tz + (q.x * ty - q.y * tx)];
}

/** The handle's axes (local when `quaternion` is given). */
export function transformGizmoAxes(quaternion: QuatLike): [Vec3, Vec3, Vec3] {
  return [rotate(1, 0, 0, quaternion), rotate(0, 1, 0, quaternion), rotate(0, 0, 1, quaternion)];
}

/**
 * The grabbable parts of a handle at `center`, `unit` world units per shape
 * unit: translate axes (both directions) and plane squares, rotate rings and
 * the view ring ('E'), or scale axes. `right`/`up` are the view's axes.
 */
export function transformGizmoPickShapes(
  mode: 'translate' | 'rotate' | 'scale',
  center: { x: number; y: number; z: number },
  quaternion: QuatLike,
  unit: number,
  right: { x: number; y: number; z: number },
  up: { x: number; y: number; z: number },
  show: { x?: boolean; y?: boolean; z?: boolean } = {},
): GizmoPickShape[] {
  const axes = transformGizmoAxes(quaternion);
  const names = ['X', 'Y', 'Z'];
  const shown = [show.x !== false, show.y !== false, show.z !== false];
  const at = (a: Vec3, t: number): Vec3 => [center.x + a[0] * t * unit, center.y + a[1] * t * unit, center.z + a[2] * t * unit];
  const ring = (u: Vec3, v: Vec3, radius: number): Vec3[] => {
    const out: Vec3[] = [];
    for (let i = 0; i < 48; i++) {
      for (const a of [(i / 48) * Math.PI * 2, ((i + 1) / 48) * Math.PI * 2]) {
        out.push([0, 1, 2].map((j) => [center.x, center.y, center.z][j] + (u[j] * Math.cos(a) + v[j] * Math.sin(a)) * radius * unit) as Vec3);
      }
    }
    return out;
  };
  const shapes: GizmoPickShape[] = [];
  if (mode === 'rotate') {
    for (let i = 0; i < 3; i++) {
      if (!shown[i]) continue;
      shapes.push({ axis: names[i], segments: ring(axes[(i + 1) % 3], axes[(i + 2) % 3], 0.5) });
    }
    // The view ring turns about the camera's line of sight, so it only exists when every axis is free.
    if (shown[0] && shown[1] && shown[2]) {
      shapes.push({ axis: 'E', segments: ring([right.x, right.y, right.z], [up.x, up.y, up.z], 0.75) });
    }
    return shapes;
  }
  for (let i = 0; i < 3; i++) {
    if (!shown[i]) continue;
    const a = axes[i];
    shapes.push({ axis: names[i], segments: mode === 'translate' ? [at(a, -0.6), at(a, 0.6)] : [at(a, 0), at(a, 0.58)] });
  }
  if (mode === 'translate') {
    const planes: [number, number, string][] = [[0, 1, 'XY'], [1, 2, 'YZ'], [0, 2, 'XZ']];
    for (const [i, j, name] of planes) {
      if (!shown[i] || !shown[j]) continue;
      const corner = (s0: number, s1: number): Vec3 => {
        const p = at(axes[i], s0), d = axes[j];
        return [p[0] + d[0] * s1 * unit, p[1] + d[1] * s1 * unit, p[2] + d[2] * s1 * unit];
      };
      const area = [corner(0.075, 0.075), corner(0.225, 0.075), corner(0.225, 0.225), corner(0.075, 0.225)];
      shapes.push({ axis: name, segments: [area[0], area[1], area[1], area[2], area[2], area[3], area[3], area[0]], area });
    }
  }
  return shapes;
}
