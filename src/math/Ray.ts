/**
 * Half-line with origin and direction. API-compatible with three.js `Ray`.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */
import { Vector3 } from './Vector3';
import type { Matrix4 } from './Matrix4';
import type { Vector3Like } from './types';

interface PlaneLike {
  normal: Vector3Like;
  constant: number;
  distanceToPoint(point: Vector3Like): number;
}

interface SphereLike {
  center: Vector3Like;
  radius: number;
}

interface BoxLike {
  min: Vector3Like;
  max: Vector3Like;
}

export class Ray {
  origin: Vector3;
  direction: Vector3;

  constructor(origin: Vector3 = new Vector3(), direction: Vector3 = new Vector3(0, 0, -1)) {
    this.origin = origin;
    this.direction = direction;
  }

  set(origin: Vector3Like, direction: Vector3Like): this {
    this.origin.copy(origin);
    this.direction.copy(direction);
    return this;
  }

  copy(ray: { origin: Vector3Like; direction: Vector3Like }): this {
    this.origin.copy(ray.origin);
    this.direction.copy(ray.direction);
    return this;
  }

  at(t: number, target: Vector3): Vector3 {
    return target.copy(this.origin).addScaledVector(this.direction, t);
  }

  lookAt(v: Vector3Like): this {
    this.direction.copy(v).sub(this.origin).normalize();
    return this;
  }

  recast(t: number): this {
    this.origin.copy(this.at(t, _vector));
    return this;
  }

  closestPointToPoint(point: Vector3Like, target: Vector3): Vector3 {
    target.subVectors(point, this.origin);
    const directionDistance = target.dot(this.direction);
    if (directionDistance < 0) {
      return target.copy(this.origin);
    }
    return target.copy(this.origin).addScaledVector(this.direction, directionDistance);
  }

  distanceToPoint(point: Vector3Like): number {
    return Math.sqrt(this.distanceSqToPoint(point));
  }

  distanceSqToPoint(point: Vector3Like): number {
    const directionDistance = _vector.subVectors(point, this.origin).dot(this.direction);
    if (directionDistance < 0) {
      return this.origin.distanceToSquared(point);
    }
    _vector.copy(this.origin).addScaledVector(this.direction, directionDistance);
    return _vector.distanceToSquared(point);
  }

  distanceSqToSegment(
    v0: Vector3Like, v1: Vector3Like,
    optionalPointOnRay?: Vector3, optionalPointOnSegment?: Vector3,
  ): number {
    _segCenter.copy(v0).add(v1).multiplyScalar(0.5);
    _segDir.copy(v1).sub(v0).normalize();
    _diff.copy(this.origin).sub(_segCenter);

    const segExtent = _vector.copy(v0).distanceTo(v1) * 0.5;
    const a01 = -this.direction.dot(_segDir);
    const b0 = _diff.dot(this.direction);
    const b1 = -_diff.dot(_segDir);
    const c = _diff.lengthSq();
    const det = Math.abs(1 - a01 * a01);
    let s0: number, s1: number, sqrDist: number, extDet: number;

    if (det > 0) {
      s0 = a01 * b1 - b0;
      s1 = a01 * b0 - b1;
      extDet = segExtent * det;

      if (s0 >= 0) {
        if (s1 >= -extDet) {
          if (s1 <= extDet) {
            const invDet = 1 / det;
            s0 *= invDet;
            s1 *= invDet;
            sqrDist = s0 * (s0 + a01 * s1 + 2 * b0) + s1 * (a01 * s0 + s1 + 2 * b1) + c;
          } else {
            s1 = segExtent;
            s0 = Math.max(0, -(a01 * s1 + b0));
            sqrDist = -s0 * s0 + s1 * (s1 + 2 * b1) + c;
          }
        } else {
          s1 = -segExtent;
          s0 = Math.max(0, -(a01 * s1 + b0));
          sqrDist = -s0 * s0 + s1 * (s1 + 2 * b1) + c;
        }
      } else {
        if (s1 <= -extDet) {
          s0 = Math.max(0, -(-a01 * segExtent + b0));
          s1 = s0 > 0 ? -segExtent : Math.min(Math.max(-segExtent, -b1), segExtent);
          sqrDist = -s0 * s0 + s1 * (s1 + 2 * b1) + c;
        } else if (s1 <= extDet) {
          s0 = 0;
          s1 = Math.min(Math.max(-segExtent, -b1), segExtent);
          sqrDist = s1 * (s1 + 2 * b1) + c;
        } else {
          s0 = Math.max(0, -(a01 * segExtent + b0));
          s1 = s0 > 0 ? segExtent : Math.min(Math.max(-segExtent, -b1), segExtent);
          sqrDist = -s0 * s0 + s1 * (s1 + 2 * b1) + c;
        }
      }
    } else {
      s1 = a01 > 0 ? -segExtent : segExtent;
      s0 = Math.max(0, -(a01 * s1 + b0));
      sqrDist = -s0 * s0 + s1 * (s1 + 2 * b1) + c;
    }

    if (optionalPointOnRay) {
      optionalPointOnRay.copy(this.origin).addScaledVector(this.direction, s0);
    }
    if (optionalPointOnSegment) {
      optionalPointOnSegment.copy(_segCenter).addScaledVector(_segDir, s1);
    }
    return sqrDist;
  }

  intersectSphere(sphere: SphereLike, target: Vector3): Vector3 | null {
    if (sphere.radius < 0) return null;
    _vector.subVectors(sphere.center, this.origin);
    const tca = _vector.dot(this.direction);
    const d2 = _vector.dot(_vector) - tca * tca;
    const radius2 = sphere.radius * sphere.radius;
    if (d2 > radius2) return null;
    const thc = Math.sqrt(radius2 - d2);
    const t0 = tca - thc;
    const t1 = tca + thc;
    if (t1 < 0) return null;
    if (t0 < 0) return this.at(t1, target);
    return this.at(t0, target);
  }

  /** @deprecated Use intersectsBox() instead. */
  isIntersectionBox(b: BoxLike): boolean { return this.intersectsBox(b); }

  /** @deprecated Use intersectsPlane() instead. */
  isIntersectionPlane(p: PlaneLike): boolean { return this.intersectsPlane(p); }

  /** @deprecated Use intersectsSphere() instead. */
  isIntersectionSphere(s: SphereLike): boolean { return this.intersectsSphere(s); }

  intersectsSphere(sphere: SphereLike): boolean {
    if (sphere.radius < 0) return false;
    return this.distanceSqToPoint(sphere.center) <= sphere.radius * sphere.radius;
  }

  distanceToPlane(plane: PlaneLike): number | null {
    const n = plane.normal;
    const denominator = n.x * this.direction.x + n.y * this.direction.y + n.z * this.direction.z;
    if (denominator === 0) {
      if (plane.distanceToPoint(this.origin) === 0) {
        return 0;
      }
      return null;
    }
    const t = -(this.origin.dot(n) + plane.constant) / denominator;
    return t >= 0 ? t : null;
  }

  intersectPlane(plane: PlaneLike, target: Vector3): Vector3 | null {
    const t = this.distanceToPlane(plane);
    if (t === null) {
      return null;
    }
    return this.at(t, target);
  }

  intersectsPlane(plane: PlaneLike): boolean {
    const distToPoint = plane.distanceToPoint(this.origin);
    if (distToPoint === 0) {
      return true;
    }
    const n = plane.normal;
    const denominator = n.x * this.direction.x + n.y * this.direction.y + n.z * this.direction.z;
    return denominator * distToPoint < 0;
  }

  intersectBox(box: BoxLike, target: Vector3): Vector3 | null {
    let tmin: number, tmax: number, tymin: number, tymax: number, tzmin: number, tzmax: number;
    const invdirx = 1 / this.direction.x;
    const invdiry = 1 / this.direction.y;
    const invdirz = 1 / this.direction.z;
    const origin = this.origin;

    if (invdirx >= 0) {
      tmin = (box.min.x - origin.x) * invdirx;
      tmax = (box.max.x - origin.x) * invdirx;
    } else {
      tmin = (box.max.x - origin.x) * invdirx;
      tmax = (box.min.x - origin.x) * invdirx;
    }

    if (invdiry >= 0) {
      tymin = (box.min.y - origin.y) * invdiry;
      tymax = (box.max.y - origin.y) * invdiry;
    } else {
      tymin = (box.max.y - origin.y) * invdiry;
      tymax = (box.min.y - origin.y) * invdiry;
    }

    if (tmin > tymax || tymin > tmax) return null;
    if (tymin > tmin || isNaN(tmin)) tmin = tymin;
    if (tymax < tmax || isNaN(tmax)) tmax = tymax;

    if (invdirz >= 0) {
      tzmin = (box.min.z - origin.z) * invdirz;
      tzmax = (box.max.z - origin.z) * invdirz;
    } else {
      tzmin = (box.max.z - origin.z) * invdirz;
      tzmax = (box.min.z - origin.z) * invdirz;
    }

    if (tmin > tzmax || tzmin > tmax) return null;
    if (tzmin > tmin || tmin !== tmin) tmin = tzmin;
    if (tzmax < tmax || tmax !== tmax) tmax = tzmax;

    if (tmax < 0) return null;
    return this.at(tmin >= 0 ? tmin : tmax, target);
  }

  intersectsBox(box: BoxLike): boolean {
    return this.intersectBox(box, _vector) !== null;
  }

  intersectTriangle(
    a: Vector3Like, b: Vector3Like, c: Vector3Like, backfaceCulling: boolean, target: Vector3,
  ): Vector3 | null {
    const origin = this.origin;
    const direction = this.direction;
    const dx = direction.x, dy = direction.y, dz = direction.z;
    const aox = a.x - origin.x, aoy = a.y - origin.y, aoz = a.z - origin.z;
    const box = b.x - origin.x, boy = b.y - origin.y, boz = b.z - origin.z;
    const cox = c.x - origin.x, coy = c.y - origin.y, coz = c.z - origin.z;
    const adx = Math.abs(dx), ady = Math.abs(dy), adz = Math.abs(dz);

    let dkx: number, dky: number, dkz: number;
    let akx: number, aky: number, akz: number;
    let bkx: number, bky: number, bkz: number;
    let ckx: number, cky: number, ckz: number;

    if (adx >= ady && adx >= adz) {
      dkz = dx; akz = aox; bkz = box; ckz = cox;
      if (dx >= 0) {
        dkx = dy; dky = dz;
        akx = aoy; aky = aoz; bkx = boy; bky = boz; ckx = coy; cky = coz;
      } else {
        dkx = dz; dky = dy;
        akx = aoz; aky = aoy; bkx = boz; bky = boy; ckx = coz; cky = coy;
      }
    } else if (ady >= adz) {
      dkz = dy; akz = aoy; bkz = boy; ckz = coy;
      if (dy >= 0) {
        dkx = dz; dky = dx;
        akx = aoz; aky = aox; bkx = boz; bky = box; ckx = coz; cky = cox;
      } else {
        dkx = dx; dky = dz;
        akx = aox; aky = aoz; bkx = box; bky = boz; ckx = cox; cky = coz;
      }
    } else {
      dkz = dz; akz = aoz; bkz = boz; ckz = coz;
      if (dz >= 0) {
        dkx = dx; dky = dy;
        akx = aox; aky = aoy; bkx = box; bky = boy; ckx = cox; cky = coy;
      } else {
        dkx = dy; dky = dx;
        akx = aoy; aky = aox; bkx = boy; bky = box; ckx = coy; cky = cox;
      }
    }

    if (dkz === 0) return null;

    const sx = dkx / dkz, sy = dky / dkz, sz = 1 / dkz;
    const ax = akx - sx * akz, ay = aky - sy * akz;
    const bx = bkx - sx * bkz, by = bky - sy * bkz;
    const cx = ckx - sx * ckz, cy = cky - sy * ckz;

    const u = cx * by - cy * bx;
    const v = ax * cy - ay * cx;
    const w = bx * ay - by * ax;

    if (backfaceCulling) {
      if (u < 0 || v < 0 || w < 0) return null;
    } else if ((u < 0 || v < 0 || w < 0) && (u > 0 || v > 0 || w > 0)) {
      return null;
    }

    const det = u + v + w;
    if (det === 0) return null;

    const tScaled = sz * (u * akz + v * bkz + w * ckz);
    if (det > 0 ? tScaled < 0 : tScaled > 0) return null;

    return this.at(tScaled / det, target);
  }

  applyMatrix4(matrix4: Matrix4 | { elements: ArrayLike<number> }): this {
    this.origin.applyMatrix4(matrix4);
    this.direction.transformDirection(matrix4);
    return this;
  }

  equals(ray: Ray): boolean {
    return ray.origin.equals(this.origin) && ray.direction.equals(this.direction);
  }

  clone(): this {
    return new (this.constructor as any)().copy(this);
  }
}

const _vector = new Vector3();
const _segCenter = new Vector3();
const _segDir = new Vector3();
const _diff = new Vector3();
