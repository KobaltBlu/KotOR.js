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
  out.center.copy(local.center).applyMatrix4(matrixWorld);
  out.radius = local.radius * maxScaleOnAxis(matrixWorld);
  return out;
}

/** True if a local bounding sphere under matrixWorld intersects the frustum. */
export function isSphereVisible(local: Sphere, matrixWorld: Matrix4, frustum: Frustum): boolean {
  if (local.radius < 0) return false;
  return frustum.intersectsSphere(worldBoundingSphere(local, matrixWorld, _sphere));
}
