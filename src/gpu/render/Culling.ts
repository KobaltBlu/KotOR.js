import { Frustum, Sphere, type Matrix4 } from '@math';

const _sphere = new Sphere();

/** Largest axis scale of an affine matrix (column lengths). */
export function maxScaleOnAxis(m: Matrix4): number {
  const e = m.elements;
  const sx = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
  const sy = e[4] * e[4] + e[5] * e[5] + e[6] * e[6];
  const sz = e[8] * e[8] + e[9] * e[9] + e[10] * e[10];
  return Math.sqrt(Math.max(sx, sy, sz));
}

/** Transform a local bounding sphere to world space (radius scaled by the largest axis scale). */
export function worldBoundingSphere(local: Sphere, matrixWorld: Matrix4, out: Sphere = new Sphere()): Sphere {
  const e = matrixWorld.elements;
  if (e[3] === 0 && e[7] === 0 && e[11] === 0 && e[15] === 1) {
    const { x, y, z } = local.center;
    out.center.set(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
  } else out.center.copy(local.center).applyMatrix4(matrixWorld);
  out.radius = local.radius * maxScaleOnAxis(matrixWorld);
  return out;
}

/**
 * A mesh's bounds in world space. One that places itself has them there
 * already: its world matrix may be out of date, or shrunk to nothing.
 */
export function meshBoundingSphere(mesh: { readonly placesItself: boolean; readonly matrixWorld: Matrix4 }, local: Sphere, out: Sphere = new Sphere()): Sphere {
  return mesh.placesItself === true ? out.copy(local) : worldBoundingSphere(local, mesh.matrixWorld, out);
}

/** Screen bounds (uv, top-left origin) as [minX, minY, maxX, maxY]; empty when min > max. */
export type ScreenBounds = Float32Array;

export function clearScreenBounds(bounds: ScreenBounds): void {
  bounds[0] = bounds[1] = Infinity;
  bounds[2] = bounds[3] = -Infinity;
}

/** The whole screen. */
export function fillScreenBounds(bounds: ScreenBounds): void {
  bounds[0] = bounds[1] = 0;
  bounds[2] = bounds[3] = 1;
}

/**
 * Grow `bounds` to cover a world sphere as drawn by `viewProjection`: the
 * projected corners of the sphere's box, which hold its outline. A box that
 * reaches the camera plane or behind has no bounded outline: the bounds take
 * the whole screen.
 */
export function expandScreenBounds(bounds: ScreenBounds, sphere: Sphere, viewProjection: Matrix4): void {
  const e = viewProjection.elements;
  const { x: cx, y: cy, z: cz } = sphere.center;
  const r = sphere.radius;
  for (let i = 0; i < 8; i++) {
    const x = cx + (i & 1 ? r : -r), y = cy + (i & 2 ? r : -r), z = cz + (i & 4 ? r : -r);
    const w = e[3] * x + e[7] * y + e[11] * z + e[15];
    if (!(w > 1e-6)) { fillScreenBounds(bounds); return; }
    const u = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w) * 0.5 + 0.5;
    const v = 0.5 - ((e[1] * x + e[5] * y + e[9] * z + e[13]) / w) * 0.5;
    if (u < bounds[0]) bounds[0] = u;
    if (v < bounds[1]) bounds[1] = v;
    if (u > bounds[2]) bounds[2] = u;
    if (v > bounds[3]) bounds[3] = v;
  }
}

/** True if a local bounding sphere under matrixWorld intersects the frustum. */
export function isSphereVisible(local: Sphere, matrixWorld: Matrix4, frustum: Frustum): boolean {
  if (local.radius < 0) return false;
  return frustum.intersectsSphere(worldBoundingSphere(local, matrixWorld, _sphere));
}
