import * as THREE from 'three';
import * as M from '@math';
import { expectClose, makeRng, range, vec3, vec4 } from './parity-helpers';

const N = 200;

function randomTRS(rng: () => number): [M.Matrix4, THREE.Matrix4] {
  const p = [range(rng, -20, 20), range(rng, -20, 20), range(rng, -20, 20)];
  const q = [range(rng, -1, 1), range(rng, -1, 1), range(rng, -1, 1), range(rng, -1, 1)];
  const s = [range(rng, 0.2, 3), range(rng, 0.2, 3), range(rng, 0.2, 3)];
  return [
    new M.Matrix4().compose(new M.Vector3(...p), new M.Quaternion(...q).normalize(), new M.Vector3(...s)),
    new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion(...q).normalize(), new THREE.Vector3(...s)),
  ];
}

function randomDense(rng: () => number): [M.Matrix4, THREE.Matrix4] {
  const e = Array.from({ length: 16 }, () => range(rng, -4, 4));
  return [new M.Matrix4().fromArray(e), new THREE.Matrix4().fromArray(e)];
}

describe('@math Matrix4 parity with three', () => {
  it('multiply, invert, determinant, transpose', () => {
    const rng = makeRng(11);
    for (let i = 0; i < N; i++) {
      const [a, ta] = randomDense(rng);
      const [b, tb] = randomDense(rng);
      expectClose(a.clone().multiply(b).elements, ta.clone().multiply(tb).elements, 1e-12, 'multiply');
      expectClose(a.clone().premultiply(b).elements, ta.clone().premultiply(tb).elements, 1e-12, 'premultiply');
      expectClose(a.determinant(), ta.determinant(), 1e-9, 'determinant');
      expectClose(a.clone().invert().elements, ta.clone().invert().elements, 1e-9, 'invert');
      expectClose(a.clone().transpose().elements, ta.clone().transpose().elements, 0, 'transpose');
      expectClose(a.getMaxScaleOnAxis(), ta.getMaxScaleOnAxis(), 1e-12, 'getMaxScaleOnAxis');
    }
    // Singular matrices invert to zero.
    expectClose(new M.Matrix4().makeScale(0, 1, 1).invert().elements, new THREE.Matrix4().makeScale(0, 1, 1).invert().elements, 0, 'singular');
  });

  it('compose/decompose round trip and extractRotation', () => {
    const rng = makeRng(12);
    for (let i = 0; i < N; i++) {
      const [m, tm] = randomTRS(rng);
      expectClose(m.elements, tm.elements, 1e-12, 'compose');
      const p = new M.Vector3(), q = new M.Quaternion(), s = new M.Vector3();
      const tp = new THREE.Vector3(), tq = new THREE.Quaternion(), ts = new THREE.Vector3();
      m.decompose(p, q, s);
      tm.decompose(tp, tq, ts);
      expectClose([...vec3(p), ...vec4(q), ...vec3(s)], [...vec3(tp), ...vec4(tq), ...vec3(ts)], 1e-9, 'decompose');
      expectClose(new M.Matrix4().extractRotation(m).elements, new THREE.Matrix4().extractRotation(tm).elements, 1e-12, 'extractRotation');
      expectClose(new M.Matrix4().extractRotation(tm).elements, new THREE.Matrix4().extractRotation(tm).elements, 1e-12, 'extractRotation(three)');
    }
    // Mirrored scale is folded into X like three.
    const mirror = new M.Matrix4().makeScale(-2, 3, 4);
    const tmirror = new THREE.Matrix4().makeScale(-2, 3, 4);
    const s = new M.Vector3(), ts = new THREE.Vector3();
    mirror.decompose(new M.Vector3(), new M.Quaternion(), s);
    tmirror.decompose(new THREE.Vector3(), new THREE.Quaternion(), ts);
    expectClose(vec3(s), vec3(ts), 1e-12, 'decompose mirrored');
  });

  it('makeRotation*, makeShear, makeBasis, lookAt', () => {
    const rng = makeRng(13);
    for (let i = 0; i < N; i++) {
      const a = range(rng, -7, 7);
      expectClose(new M.Matrix4().makeRotationX(a).elements, new THREE.Matrix4().makeRotationX(a).elements, 1e-12, 'rotX');
      expectClose(new M.Matrix4().makeRotationY(a).elements, new THREE.Matrix4().makeRotationY(a).elements, 1e-12, 'rotY');
      expectClose(new M.Matrix4().makeRotationZ(a).elements, new THREE.Matrix4().makeRotationZ(a).elements, 1e-12, 'rotZ');
      const axis = [range(rng, -1, 1), range(rng, -1, 1), range(rng, -1, 1)];
      expectClose(
        new M.Matrix4().makeRotationAxis(new M.Vector3(...axis).normalize(), a).elements,
        new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...axis).normalize(), a).elements,
        1e-12, 'rotAxis',
      );
      expectClose(
        new M.Matrix4().makeShear(0.1, 0.2, 0.3, 0.4, 0.5, 0.6).elements,
        new THREE.Matrix4().makeShear(0.1, 0.2, 0.3, 0.4, 0.5, 0.6).elements,
        0, 'shear',
      );
      const eye = [range(rng, -9, 9), range(rng, -9, 9), range(rng, -9, 9)];
      const target = [range(rng, -9, 9), range(rng, -9, 9), range(rng, -9, 9)];
      expectClose(
        new M.Matrix4().lookAt(new M.Vector3(...eye), new M.Vector3(...target), new M.Vector3(0, 0, 1)).elements,
        new THREE.Matrix4().lookAt(new THREE.Vector3(...eye), new THREE.Vector3(...target), new THREE.Vector3(0, 0, 1)).elements,
        1e-12, 'lookAt',
      );
    }
    // Degenerate lookAt (eye == target, up parallel to view) follows three's fallbacks.
    expectClose(
      new M.Matrix4().lookAt(new M.Vector3(), new M.Vector3(), new M.Vector3(0, 1, 0)).elements,
      new THREE.Matrix4().lookAt(new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)).elements,
      0, 'lookAt degenerate',
    );
    expectClose(
      new M.Matrix4().lookAt(new M.Vector3(0, 0, 0), new M.Vector3(0, 0, -1), new M.Vector3(0, 0, 1)).elements,
      new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, 1)).elements,
      1e-12, 'lookAt up parallel',
    );
  });

  const systems = [
    [M.WebGLCoordinateSystem, THREE.WebGLCoordinateSystem, false],
    [M.WebGPUCoordinateSystem, THREE.WebGPUCoordinateSystem, false],
    [M.WebGPUCoordinateSystem, THREE.WebGPUCoordinateSystem, true],
  ] as const;

  it.each(systems)('projection matrices and frustum (system %d, reversed %s)', (ours, theirs, reversed) => {
    const rng = makeRng(14 + ours + (reversed ? 1 : 0));
    for (let i = 0; i < 50; i++) {
      const near = range(rng, 0.01, 1), far = range(rng, 50, 5000);
      const l = -range(rng, 0.1, 1), r = range(rng, 0.1, 1), t = range(rng, 0.1, 1), b = -range(rng, 0.1, 1);

      const persp = new M.Matrix4().makePerspective(l, r, t, b, near, far, ours, reversed);
      const tpersp = new THREE.Matrix4().makePerspective(l, r, t, b, near, far, theirs, reversed);
      expectClose(persp.elements, tpersp.elements, 1e-12, 'makePerspective');

      const ortho = new M.Matrix4().makeOrthographic(l * 10, r * 10, t * 10, b * 10, near, far, ours, reversed);
      const tortho = new THREE.Matrix4().makeOrthographic(l * 10, r * 10, t * 10, b * 10, near, far, theirs, reversed);
      expectClose(ortho.elements, tortho.elements, 1e-12, 'makeOrthographic');

      for (const [pm, tpm] of [[persp, tpersp], [ortho, tortho]] as const) {
        const f = new M.Frustum().setFromProjectionMatrix(pm, ours, reversed);
        const tf = new THREE.Frustum().setFromProjectionMatrix(tpm, theirs, reversed);
        for (let p = 0; p < 6; p++) {
          expectClose([...vec3(f.planes[p].normal), f.planes[p].constant], [...vec3(tf.planes[p].normal), tf.planes[p].constant], 1e-9, `plane ${p}`);
        }
        for (let k = 0; k < 20; k++) {
          const c = [range(rng, -5, 5), range(rng, -5, 5), -range(rng, 0, far * 1.2)];
          const rad = range(rng, 0, 3);
          expect(f.containsPoint(new M.Vector3(...c))).toBe(tf.containsPoint(new THREE.Vector3(...c)));
          expect(f.intersectsSphere(new M.Sphere(new M.Vector3(...c), rad)))
            .toBe(tf.intersectsSphere(new THREE.Sphere(new THREE.Vector3(...c), rad)));
          const box = new M.Box3().setFromCenterAndSize(new M.Vector3(...c), new M.Vector3(rad, rad, rad));
          const tbox = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...c), new THREE.Vector3(rad, rad, rad));
          expect(f.intersectsBox(box)).toBe(tf.intersectsBox(tbox));
        }
      }
    }
  });
});

describe('@math Matrix3 parity with three', () => {
  it('normal matrix, invert, uv transform', () => {
    const rng = makeRng(15);
    for (let i = 0; i < N; i++) {
      const [m, tm] = randomTRS(rng);
      expectClose(new M.Matrix3().getNormalMatrix(m).elements, new THREE.Matrix3().getNormalMatrix(tm).elements, 1e-9, 'getNormalMatrix');
      const m3 = new M.Matrix3().setFromMatrix4(m);
      const tm3 = new THREE.Matrix3().setFromMatrix4(tm);
      expectClose(m3.clone().invert().elements, tm3.clone().invert().elements, 1e-9, 'invert');
      expectClose(m3.determinant(), tm3.determinant(), 1e-9, 'determinant');
      const args = [range(rng, -1, 1), range(rng, -1, 1), range(rng, 0.5, 2), range(rng, 0.5, 2), range(rng, -3, 3), 0.5, 0.5] as const;
      expectClose(new M.Matrix3().setUvTransform(...args).elements, new THREE.Matrix3().setUvTransform(...args).elements, 1e-12, 'setUvTransform');
    }
  });
});
