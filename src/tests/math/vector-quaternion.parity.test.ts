import * as THREE from 'three';
import * as M from '@math';
import { expectClose, makeRng, range, vec3, vec4 } from './parity-helpers';

const ORDERS = ['XYZ', 'YXZ', 'ZXY', 'ZYX', 'YZX', 'XZY'] as const;
const N = 200;

function randomPair3(rng: () => number, s = 10): [M.Vector3, THREE.Vector3] {
  const x = range(rng, -s, s), y = range(rng, -s, s), z = range(rng, -s, s);
  return [new M.Vector3(x, y, z), new THREE.Vector3(x, y, z)];
}

function randomQuatPair(rng: () => number): [M.Quaternion, THREE.Quaternion] {
  const x = range(rng, -1, 1), y = range(rng, -1, 1), z = range(rng, -1, 1), w = range(rng, -1, 1);
  return [new M.Quaternion(x, y, z, w).normalize(), new THREE.Quaternion(x, y, z, w).normalize()];
}

describe('@math Vector parity with three', () => {
  it('Vector3 arithmetic and products', () => {
    const rng = makeRng(1);
    for (let i = 0; i < N; i++) {
      const [a, ta] = randomPair3(rng);
      const [b, tb] = randomPair3(rng);
      const s = range(rng, -3, 3);

      expectClose(vec3(a.clone().add(b)), vec3(ta.clone().add(tb)), 1e-12, 'add');
      expectClose(vec3(a.clone().cross(b)), vec3(ta.clone().cross(tb)), 1e-12, 'cross');
      expectClose(a.dot(b), ta.dot(tb), 1e-12, 'dot');
      expectClose(vec3(a.clone().normalize()), vec3(ta.clone().normalize()), 1e-12, 'normalize');
      expectClose(vec3(a.clone().lerp(b, s)), vec3(ta.clone().lerp(tb, s)), 1e-12, 'lerp');
      expectClose(vec3(a.clone().projectOnVector(b)), vec3(ta.clone().projectOnVector(tb)), 1e-12, 'projectOnVector');
      expectClose(vec3(a.clone().reflect(b.clone().normalize())), vec3(ta.clone().reflect(tb.clone().normalize())), 1e-12, 'reflect');
      expectClose(a.angleTo(b), ta.angleTo(tb), 1e-12, 'angleTo');
      expectClose(a.distanceTo(b), ta.distanceTo(tb), 1e-12, 'distanceTo');
      expectClose(vec3(a.clone().clampLength(1, 4)), vec3(ta.clone().clampLength(1, 4)), 1e-12, 'clampLength');
    }
  });

  it('Vector3 transforms by quaternion, matrices and euler', () => {
    const rng = makeRng(2);
    for (let i = 0; i < N; i++) {
      const [v, tv] = randomPair3(rng);
      const [q, tq] = randomQuatPair(rng);
      const [p, tp] = randomPair3(rng);
      const [s, ts] = randomPair3(rng, 3);
      const m = new M.Matrix4().compose(p, q, s);
      const tm = new THREE.Matrix4().compose(tp, tq, ts);

      expectClose(vec3(v.clone().applyQuaternion(q)), vec3(tv.clone().applyQuaternion(tq)), 1e-12, 'applyQuaternion');
      expectClose(vec3(v.clone().applyMatrix4(m)), vec3(tv.clone().applyMatrix4(tm)), 1e-12, 'applyMatrix4');
      expectClose(vec3(v.clone().transformDirection(m)), vec3(tv.clone().transformDirection(tm)), 1e-12, 'transformDirection');
      expectClose(
        vec3(v.clone().applyNormalMatrix(new M.Matrix3().getNormalMatrix(m))),
        vec3(tv.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(tm))),
        1e-9, 'applyNormalMatrix',
      );

      const order = ORDERS[i % ORDERS.length];
      const e = new M.Euler(range(rng, -3, 3), range(rng, -3, 3), range(rng, -3, 3), order);
      const te = new THREE.Euler(e.x, e.y, e.z, order);
      expectClose(vec3(v.clone().applyEuler(e)), vec3(tv.clone().applyEuler(te)), 1e-12, 'applyEuler');

      expectClose(vec3(new M.Vector3().setFromMatrixScale(m)), vec3(new THREE.Vector3().setFromMatrixScale(tm)), 1e-12, 'setFromMatrixScale');
    }
  });

  it('Vector3 spherical and cylindrical coordinates', () => {
    const rng = makeRng(3);
    for (let i = 0; i < N; i++) {
      const r = range(rng, 0.1, 10), phi = range(rng, 0, Math.PI), theta = range(rng, -Math.PI, Math.PI);
      expectClose(
        vec3(new M.Vector3().setFromSphericalCoords(r, phi, theta)),
        vec3(new THREE.Vector3().setFromSphericalCoords(r, phi, theta)),
        1e-12, 'setFromSphericalCoords',
      );
      const [v, tv] = randomPair3(rng);
      const s = new M.Spherical().setFromVector3(v);
      const ts = new THREE.Spherical().setFromVector3(tv);
      expectClose([s.radius, s.phi, s.theta], [ts.radius, ts.phi, ts.theta], 1e-12, 'Spherical.setFromVector3');
    }
  });

  it('Vector2 and Vector4 basics', () => {
    const rng = makeRng(4);
    for (let i = 0; i < N; i++) {
      const x = range(rng, -5, 5), y = range(rng, -5, 5), a = range(rng, -3, 3);
      const v = new M.Vector2(x, y).rotateAround(new M.Vector2(1, 2), a);
      const tv = new THREE.Vector2(x, y).rotateAround(new THREE.Vector2(1, 2), a);
      expectClose([v.x, v.y], [tv.x, tv.y], 1e-12, 'Vector2.rotateAround');
      expectClose(new M.Vector2(x, y).angle(), new THREE.Vector2(x, y).angle(), 1e-12, 'Vector2.angle');

      const [q, tq] = randomQuatPair(rng);
      const v4 = new M.Vector4().setAxisAngleFromQuaternion(q);
      const tv4 = new THREE.Vector4().setAxisAngleFromQuaternion(tq);
      expectClose(vec4(v4), vec4(tv4), 1e-9, 'Vector4.setAxisAngleFromQuaternion');

      const m = new M.Matrix4().makeRotationFromQuaternion(q);
      const tm = new THREE.Matrix4().makeRotationFromQuaternion(tq);
      expectClose(
        vec4(new M.Vector4().setAxisAngleFromRotationMatrix(m)),
        vec4(new THREE.Vector4().setAxisAngleFromRotationMatrix(tm)),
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
        const tq = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, order));
        expectClose(vec4(q), vec4(tq), 1e-12, `setFromEuler ${order}`);

        const e = new M.Euler().setFromQuaternion(q, order);
        const te = new THREE.Euler().setFromQuaternion(tq, order);
        expectClose([e.x, e.y, e.z], [te.x, te.y, te.z], 1e-9, `Euler.setFromQuaternion ${order}`);
        expect(e.order).toBe(te.order);
      }
    }
  });

  it('Euler.setFromRotationMatrix near gimbal lock', () => {
    for (const order of ORDERS) {
      for (const pitch of [Math.PI / 2, -Math.PI / 2, Math.PI / 2 - 1e-8]) {
        const m = new M.Matrix4().makeRotationFromEuler(new M.Euler(0.3, pitch, -0.7, order));
        const tm = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.3, pitch, -0.7, order));
        expectClose(m.elements, tm.elements, 1e-12, `makeRotationFromEuler ${order}`);
        const e = new M.Euler().setFromRotationMatrix(m, order);
        const te = new THREE.Euler().setFromRotationMatrix(tm, order);
        expectClose([e.x, e.y, e.z], [te.x, te.y, te.z], 1e-9, `setFromRotationMatrix ${order}`);
      }
    }
  });

  it('slerp, multiply, invert, angleTo, rotateTowards', () => {
    const rng = makeRng(6);
    for (let i = 0; i < N; i++) {
      const [a, ta] = randomQuatPair(rng);
      const [b, tb] = randomQuatPair(rng);
      const t = rng();
      expectClose(vec4(a.clone().slerp(b, t)), vec4(ta.clone().slerp(tb, t)), 1e-12, 'slerp');
      expectClose(vec4(a.clone().multiply(b)), vec4(ta.clone().multiply(tb)), 1e-12, 'multiply');
      expectClose(vec4(a.clone().premultiply(b)), vec4(ta.clone().premultiply(tb)), 1e-12, 'premultiply');
      expectClose(vec4(a.clone().invert()), vec4(ta.clone().invert()), 1e-12, 'invert');
      expectClose(a.angleTo(b), ta.angleTo(tb), 1e-9, 'angleTo');
      expectClose(vec4(a.clone().rotateTowards(b, 0.2)), vec4(ta.clone().rotateTowards(tb, 0.2)), 1e-9, 'rotateTowards');
    }
  });

  it('setFromUnitVectors, setFromAxisAngle, setFromRotationMatrix', () => {
    const rng = makeRng(7);
    for (let i = 0; i < N; i++) {
      const [a, ta] = randomPair3(rng);
      const [b, tb] = randomPair3(rng);
      a.normalize(); ta.normalize(); b.normalize(); tb.normalize();
      expectClose(
        vec4(new M.Quaternion().setFromUnitVectors(a, b)),
        vec4(new THREE.Quaternion().setFromUnitVectors(ta, tb)),
        1e-12, 'setFromUnitVectors',
      );
      const angle = range(rng, -7, 7);
      expectClose(
        vec4(new M.Quaternion().setFromAxisAngle(a, angle)),
        vec4(new THREE.Quaternion().setFromAxisAngle(ta, angle)),
        1e-12, 'setFromAxisAngle',
      );
      const [q, tq] = randomQuatPair(rng);
      const m = new M.Matrix4().makeRotationFromQuaternion(q);
      const tm = new THREE.Matrix4().makeRotationFromQuaternion(tq);
      expectClose(
        vec4(new M.Quaternion().setFromRotationMatrix(m)),
        vec4(new THREE.Quaternion().setFromRotationMatrix(tm)),
        1e-9, 'setFromRotationMatrix',
      );
    }
    // Opposite vectors take the special-case branch.
    expectClose(
      vec4(new M.Quaternion().setFromUnitVectors(new M.Vector3(1, 0, 0), new M.Vector3(-1, 0, 0))),
      vec4(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0))),
      1e-12, 'setFromUnitVectors opposite',
    );
  });

  it('Euler <-> Quaternion change callbacks stay in sync like Object3D', () => {
    const e = new M.Euler();
    const q = new M.Quaternion();
    e._onChange(() => q.setFromEuler(e, false));
    q._onChange(() => e.setFromQuaternion(q, undefined, false));
    e.set(0.1, 0.2, 0.3);
    const tq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0.2, 0.3));
    expectClose(vec4(q), vec4(tq), 1e-12, 'euler -> quaternion');
    q.set(0, 0, Math.SQRT1_2, Math.SQRT1_2);
    expectClose([e.x, e.y, e.z], [0, 0, Math.PI / 2], 1e-12, 'quaternion -> euler');
  });
});

describe('@math and three objects interoperate at runtime', () => {
  it('copies between libraries in both directions', () => {
    const q = new M.Quaternion(0.1, 0.2, 0.3, 0.9).normalize();
    const tq = new THREE.Quaternion().copy(q as unknown as THREE.Quaternion);
    expectClose(vec4(tq), vec4(q), 0, 'three.copy(ours)');
    const back = new M.Quaternion().copy(tq);
    expectClose(vec4(back), vec4(q), 0, 'ours.copy(three)');

    const e = new M.Euler(0.4, -0.2, 1.1, 'ZYX');
    const te = new THREE.Euler().copy(e as unknown as THREE.Euler);
    expect([te.x, te.y, te.z, te.order]).toEqual([0.4, -0.2, 1.1, 'ZYX']);
    const e2 = new M.Euler().copy(te);
    expect([e2.x, e2.y, e2.z, e2.order]).toEqual([0.4, -0.2, 1.1, 'ZYX']);

    // three's compose reads our quaternion's internal fields.
    const m = new THREE.Matrix4().compose(
      new M.Vector3(1, 2, 3) as unknown as THREE.Vector3,
      q as unknown as THREE.Quaternion,
      new M.Vector3(1, 1, 1) as unknown as THREE.Vector3,
    );
    const ours = new M.Matrix4().compose(new M.Vector3(1, 2, 3), q, new M.Vector3(1, 1, 1));
    expectClose(m.elements, ours.elements, 1e-12, 'three compose with our quaternion');
  });

  it('brand flags match three', () => {
    expect(new M.Vector3().isVector3).toBe(true);
    expect(M.isVector3(new THREE.Vector3())).toBe(true);
    expect(M.isVector3(new M.Vector2())).toBe(false);
    expect(M.isMatrix4(new THREE.Matrix4())).toBe(true);
    expect(M.isMatrix4(new M.Matrix4())).toBe(true);
    expect(M.isBox3(new THREE.Box3())).toBe(true);
    expect(M.isQuaternion(new M.Quaternion())).toBe(true);
    expect(M.isColor(new THREE.Color())).toBe(true);
  });
});
