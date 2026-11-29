/**
 * @math vectors, quaternions and eulers against values recorded from three.js r186.
 */
import { describe, expect, it } from '@jest/globals';
import * as M from '@math';
import { golden } from '../helpers/golden';
import { expectClose, makeRng, range, vec3, vec4 } from './parity-helpers';

const ORDERS = ['XYZ', 'YXZ', 'ZXY', 'ZYX', 'YZX', 'XZY'] as const;
const N = 200;
const G = golden('vector-quaternion');

function random3(rng: () => number, s = 10): M.Vector3 {
  const x = range(rng, -s, s), y = range(rng, -s, s), z = range(rng, -s, s);
  return new M.Vector3(x, y, z);
}

function randomQuat(rng: () => number): M.Quaternion {
  const x = range(rng, -1, 1), y = range(rng, -1, 1), z = range(rng, -1, 1), w = range(rng, -1, 1);
  return new M.Quaternion(x, y, z, w).normalize();
}

describe('@math Vector parity with three', () => {
  it('Vector3 arithmetic and products', () => {
    const rng = makeRng(1);
    for (let i = 0; i < N; i++) {
      const a = random3(rng);
      const b = random3(rng);
      const s = range(rng, -3, 3);

      expectClose(vec3(a.clone().add(b)), G<any>(), 1e-12, 'add');
      expectClose(vec3(a.clone().cross(b)), G<any>(), 1e-12, 'cross');
      expectClose(a.dot(b), G<any>(), 1e-12, 'dot');
      expectClose(vec3(a.clone().normalize()), G<any>(), 1e-12, 'normalize');
      expectClose(vec3(a.clone().lerp(b, s)), G<any>(), 1e-12, 'lerp');
      expectClose(vec3(a.clone().projectOnVector(b)), G<any>(), 1e-12, 'projectOnVector');
      expectClose(vec3(a.clone().reflect(b.clone().normalize())), G<any>(), 1e-12, 'reflect');
      expectClose(a.angleTo(b), G<any>(), 1e-12, 'angleTo');
      expectClose(a.distanceTo(b), G<any>(), 1e-12, 'distanceTo');
      expectClose(vec3(a.clone().clampLength(1, 4)), G<any>(), 1e-12, 'clampLength');
    }
  });

  it('Vector3 transforms by quaternion, matrices and euler', () => {
    const rng = makeRng(2);
    for (let i = 0; i < N; i++) {
      const v = random3(rng);
      const q = randomQuat(rng);
      const p = random3(rng);
      const s = random3(rng, 3);
      const m = new M.Matrix4().compose(p, q, s);

      expectClose(vec3(v.clone().applyQuaternion(q)), G<any>(), 1e-12, 'applyQuaternion');
      expectClose(vec3(v.clone().applyMatrix4(m)), G<any>(), 1e-12, 'applyMatrix4');
      expectClose(vec3(v.clone().transformDirection(m)), G<any>(), 1e-12, 'transformDirection');
      expectClose(
        vec3(v.clone().applyNormalMatrix(new M.Matrix3().getNormalMatrix(m))),
        G<any>(),
        1e-9, 'applyNormalMatrix',
      );

      const order = ORDERS[i % ORDERS.length];
      const e = new M.Euler(range(rng, -3, 3), range(rng, -3, 3), range(rng, -3, 3), order);
      expectClose(vec3(v.clone().applyEuler(e)), G<any>(), 1e-12, 'applyEuler');

      expectClose(vec3(new M.Vector3().setFromMatrixScale(m)), G<any>(), 1e-12, 'setFromMatrixScale');
    }
  });

  it('Vector3 spherical and cylindrical coordinates', () => {
    const rng = makeRng(3);
    for (let i = 0; i < N; i++) {
      const r = range(rng, 0.1, 10), phi = range(rng, 0, Math.PI), theta = range(rng, -Math.PI, Math.PI);
      expectClose(
        vec3(new M.Vector3().setFromSphericalCoords(r, phi, theta)),
        G<any>(),
        1e-12, 'setFromSphericalCoords',
      );
      const v = random3(rng);
      const s = new M.Spherical().setFromVector3(v);
      expectClose([s.radius, s.phi, s.theta], G<any>(), 1e-12, 'Spherical.setFromVector3');
    }
  });

  it('Vector2 and Vector4 basics', () => {
    const rng = makeRng(4);
    for (let i = 0; i < N; i++) {
      const x = range(rng, -5, 5), y = range(rng, -5, 5), a = range(rng, -3, 3);
      const v = new M.Vector2(x, y).rotateAround(new M.Vector2(1, 2), a);
      expectClose([v.x, v.y], G<any>(), 1e-12, 'Vector2.rotateAround');
      expectClose(new M.Vector2(x, y).angle(), G<any>(), 1e-12, 'Vector2.angle');

      const q = randomQuat(rng);
      const v4 = new M.Vector4().setAxisAngleFromQuaternion(q);
      expectClose(vec4(v4), G<any>(), 1e-9, 'Vector4.setAxisAngleFromQuaternion');

      const m = new M.Matrix4().makeRotationFromQuaternion(q);
      expectClose(
        vec4(new M.Vector4().setAxisAngleFromRotationMatrix(m)),
        G<any>(),
        1e-9, 'Vector4.setAxisAngleFromRotationMatrix',
      );
    }
  });
});

describe('@math Quaternion and Euler parity with three', () => {
  it('setFromEuler and Euler.setFromQuaternion in every order', () => {
    const rng = makeRng(5);
    for (const order of ORDERS) {
      for (let i = 0; i < N; i++) {
        const x = range(rng, -Math.PI, Math.PI), y = range(rng, -Math.PI, Math.PI), z = range(rng, -Math.PI, Math.PI);
        const q = new M.Quaternion().setFromEuler(new M.Euler(x, y, z, order));
        expectClose(vec4(q), G<any>(), 1e-12, `setFromEuler ${order}`);

        const e = new M.Euler().setFromQuaternion(q, order);
        expectClose([e.x, e.y, e.z], G<any>(), 1e-9, `Euler.setFromQuaternion ${order}`);
        expect(e.order).toBe(G<any>());
      }
    }
  });

  it('Euler.setFromRotationMatrix near gimbal lock', () => {
    for (const order of ORDERS) {
      for (const pitch of [Math.PI / 2, -Math.PI / 2, Math.PI / 2 - 1e-8]) {
        const m = new M.Matrix4().makeRotationFromEuler(new M.Euler(0.3, pitch, -0.7, order));
        expectClose(m.elements, G<any>(), 1e-12, `makeRotationFromEuler ${order}`);
        const e = new M.Euler().setFromRotationMatrix(m, order);
        expectClose([e.x, e.y, e.z], G<any>(), 1e-9, `setFromRotationMatrix ${order}`);
      }
    }
  });

  it('slerp, multiply, invert, angleTo, rotateTowards', () => {
    const rng = makeRng(6);
    for (let i = 0; i < N; i++) {
      const a = randomQuat(rng);
      const b = randomQuat(rng);
      const t = rng();
      expectClose(vec4(a.clone().slerp(b, t)), G<any>(), 1e-12, 'slerp');
      expectClose(vec4(a.clone().multiply(b)), G<any>(), 1e-12, 'multiply');
      expectClose(vec4(a.clone().premultiply(b)), G<any>(), 1e-12, 'premultiply');
      expectClose(vec4(a.clone().invert()), G<any>(), 1e-12, 'invert');
      expectClose(a.angleTo(b), G<any>(), 1e-9, 'angleTo');
      expectClose(vec4(a.clone().rotateTowards(b, 0.2)), G<any>(), 1e-9, 'rotateTowards');
    }
  });

  it('setFromUnitVectors, setFromAxisAngle, setFromRotationMatrix', () => {
    const rng = makeRng(7);
    for (let i = 0; i < N; i++) {
      const a = random3(rng);
      const b = random3(rng);
      a.normalize(); b.normalize();
      expectClose(
        vec4(new M.Quaternion().setFromUnitVectors(a, b)),
        G<any>(),
        1e-12, 'setFromUnitVectors',
      );
      const angle = range(rng, -7, 7);
      expectClose(
        vec4(new M.Quaternion().setFromAxisAngle(a, angle)),
        G<any>(),
        1e-12, 'setFromAxisAngle',
      );
      const q = randomQuat(rng);
      const m = new M.Matrix4().makeRotationFromQuaternion(q);
      expectClose(
        vec4(new M.Quaternion().setFromRotationMatrix(m)),
        G<any>(),
        1e-9, 'setFromRotationMatrix',
      );
    }
    // Opposite vectors take the special-case branch.
    expectClose(
      vec4(new M.Quaternion().setFromUnitVectors(new M.Vector3(1, 0, 0), new M.Vector3(-1, 0, 0))),
      G<any>(),
      1e-12, 'setFromUnitVectors opposite',
    );
  });

  it('Euler <-> Quaternion change callbacks stay in sync like Object3D', () => {
    const e = new M.Euler();
    const q = new M.Quaternion();
    e._onChange(() => q.setFromEuler(e, false));
    q._onChange(() => e.setFromQuaternion(q, undefined, false));
    e.set(0.1, 0.2, 0.3);
    expectClose(vec4(q), G<any>(), 1e-12, 'euler -> quaternion');
    q.set(0, 0, Math.SQRT1_2, Math.SQRT1_2);
    expectClose([e.x, e.y, e.z], [0, 0, Math.PI / 2], 1e-12, 'quaternion -> euler');
  });
});

describe('@math brand flags', () => {
  it('identify each type', () => {
    expect(new M.Vector3().isVector3).toBe(true);
    expect(M.isVector3(new M.Vector3())).toBe(true);
    expect(M.isVector3(new M.Vector2())).toBe(false);
    expect(M.isMatrix4(new M.Matrix4())).toBe(true);
    expect(M.isBox3(new M.Box3())).toBe(true);
    expect(M.isQuaternion(new M.Quaternion())).toBe(true);
    expect(M.isColor(new M.Color())).toBe(true);
  });
});
