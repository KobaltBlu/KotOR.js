import * as THREE from 'three';
import * as M from '@math';
import { expectClose, makeRng, range, vec3 } from './parity-helpers';

const N = 200;

function rv(rng: () => number, s = 10): number[] {
  return [range(rng, -s, s), range(rng, -s, s), range(rng, -s, s)];
}

function boxPair(rng: () => number): [M.Box3, THREE.Box3] {
  const a = rv(rng), b = rv(rng);
  return [
    new M.Box3().setFromPoints([new M.Vector3(...a), new M.Vector3(...b)]),
    new THREE.Box3().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]),
  ];
}

const boxArr = (b: { min: M.Vector3Like; max: M.Vector3Like }): number[] => [...vec3(b.min), ...vec3(b.max)];

describe('@math Box3 / Sphere / Plane parity with three', () => {
  it('Box3 queries and transforms', () => {
    const rng = makeRng(21);
    for (let i = 0; i < N; i++) {
      const [a, ta] = boxPair(rng);
      const [b, tb] = boxPair(rng);
      const p = rv(rng, 12);
      const m = new M.Matrix4().makeRotationFromEuler(new M.Euler(...rv(rng, 3))).setPosition(...(rv(rng) as [number, number, number]));
      const tm = new THREE.Matrix4().fromArray(m.elements);

      expect(a.intersectsBox(b)).toBe(ta.intersectsBox(tb));
      expect(a.containsPoint(new M.Vector3(...p))).toBe(ta.containsPoint(new THREE.Vector3(...p)));
      expectClose(a.distanceToPoint(new M.Vector3(...p)), ta.distanceToPoint(new THREE.Vector3(...p)), 1e-12, 'distanceToPoint');
      expectClose(boxArr(a.clone().union(b)), boxArr(ta.clone().union(tb)), 0, 'union');
      expectClose(boxArr(a.clone().intersect(b)), boxArr(ta.clone().intersect(tb)), 0, 'intersect');
      expectClose(boxArr(a.clone().applyMatrix4(m)), boxArr(ta.clone().applyMatrix4(tm)), 1e-12, 'applyMatrix4');
      expectClose(vec3(a.clampPoint(new M.Vector3(...p), new M.Vector3())), vec3(ta.clampPoint(new THREE.Vector3(...p), new THREE.Vector3())), 0, 'clampPoint');

      const s = a.getBoundingSphere(new M.Sphere());
      const ts = ta.getBoundingSphere(new THREE.Sphere());
      expectClose([...vec3(s.center), s.radius], [...vec3(ts.center), ts.radius], 1e-12, 'getBoundingSphere');

      const plane = new M.Plane().setFromNormalAndCoplanarPoint(new M.Vector3(...rv(rng)).normalize(), new M.Vector3(...rv(rng, 3)));
      const tplane = new THREE.Plane(new THREE.Vector3(...vec3(plane.normal)), plane.constant);
      expect(a.intersectsPlane(plane)).toBe(ta.intersectsPlane(tplane));
      expect(a.intersectsSphere(new M.Sphere(new M.Vector3(...p), 2))).toBe(ta.intersectsSphere(new THREE.Sphere(new THREE.Vector3(...p), 2)));

      const tri = [rv(rng), rv(rng), rv(rng)];
      expect(a.intersectsTriangle(new M.Triangle(...tri.map((v) => new M.Vector3(...v)) as [M.Vector3, M.Vector3, M.Vector3])))
        .toBe(ta.intersectsTriangle(new THREE.Triangle(...tri.map((v) => new THREE.Vector3(...v)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3])));
    }
    expect(new M.Box3().isEmpty()).toBe(true);
    expect(new M.Box3().makeEmpty().getSize(new M.Vector3()).toArray()).toEqual([0, 0, 0]);
  });

  it('Sphere and Plane operations', () => {
    const rng = makeRng(22);
    for (let i = 0; i < N; i++) {
      const pts = Array.from({ length: 6 }, () => rv(rng));
      const s = new M.Sphere().setFromPoints(pts.map((p) => new M.Vector3(...p)));
      const ts = new THREE.Sphere().setFromPoints(pts.map((p) => new THREE.Vector3(...p)));
      expectClose([...vec3(s.center), s.radius], [...vec3(ts.center), ts.radius], 1e-12, 'Sphere.setFromPoints');

      const q = rv(rng, 20);
      s.expandByPoint(new M.Vector3(...q));
      ts.expandByPoint(new THREE.Vector3(...q));
      expectClose([...vec3(s.center), s.radius], [...vec3(ts.center), ts.radius], 1e-12, 'Sphere.expandByPoint');

      const [a, b, c] = [rv(rng), rv(rng), rv(rng)];
      const pl = new M.Plane().setFromCoplanarPoints(new M.Vector3(...a), new M.Vector3(...b), new M.Vector3(...c));
      const tpl = new THREE.Plane().setFromCoplanarPoints(new THREE.Vector3(...a), new THREE.Vector3(...b), new THREE.Vector3(...c));
      expectClose([...vec3(pl.normal), pl.constant], [...vec3(tpl.normal), tpl.constant], 1e-12, 'Plane.setFromCoplanarPoints');

      const pt = rv(rng);
      expectClose(pl.distanceToPoint(new M.Vector3(...pt)), tpl.distanceToPoint(new THREE.Vector3(...pt)), 1e-12, 'distanceToPoint');
      expectClose(vec3(pl.projectPoint(new M.Vector3(...pt), new M.Vector3())), vec3(tpl.projectPoint(new THREE.Vector3(...pt), new THREE.Vector3())), 1e-12, 'projectPoint');

      const m = new M.Matrix4().makeRotationFromEuler(new M.Euler(...rv(rng, 3))).scale(new M.Vector3(1, 2, 0.5)).setPosition(1, 2, 3);
      const tm = new THREE.Matrix4().fromArray(m.elements);
      const pl2 = pl.clone().applyMatrix4(m);
      const tpl2 = tpl.clone().applyMatrix4(tm);
      expectClose([...vec3(pl2.normal), pl2.constant], [...vec3(tpl2.normal), tpl2.constant], 1e-9, 'Plane.applyMatrix4');

      const d = rv(rng, 30), e = rv(rng, 30);
      const hit = pl.intersectLine(new M.Line3(new M.Vector3(...d), new M.Vector3(...e)), new M.Vector3());
      const thit = tpl.intersectLine(new THREE.Line3(new THREE.Vector3(...d), new THREE.Vector3(...e)), new THREE.Vector3());
      expect(hit === null).toBe(thit === null);
      if (hit && thit) expectClose(vec3(hit), vec3(thit), 1e-9, 'intersectLine');
    }
  });

  it('Line3 closest points and Line3.distanceSqToLine3', () => {
    const rng = makeRng(23);
    for (let i = 0; i < N; i++) {
      const [a, b, p] = [rv(rng), rv(rng), rv(rng)];
      const l = new M.Line3(new M.Vector3(...a), new M.Vector3(...b));
      const tl = new THREE.Line3(new THREE.Vector3(...a), new THREE.Vector3(...b));
      expectClose(l.closestPointToPointParameter(new M.Vector3(...p), true), tl.closestPointToPointParameter(new THREE.Vector3(...p), true), 1e-12, 'param');
      expectClose(vec3(l.closestPointToPoint(new M.Vector3(...p), true, new M.Vector3())), vec3(tl.closestPointToPoint(new THREE.Vector3(...p), true, new THREE.Vector3())), 1e-12, 'closestPointToPoint');
      expectClose(l.distance(), tl.distance(), 1e-12, 'distance');
    }
  });
});

describe('@math Ray and Triangle parity with three', () => {
  it('Ray intersections and distances', () => {
    const rng = makeRng(31);
    for (let i = 0; i < N; i++) {
      const o = rv(rng, 15), d = rv(rng, 1);
      const ray = new M.Ray(new M.Vector3(...o), new M.Vector3(...d).normalize());
      const tray = new THREE.Ray(new THREE.Vector3(...o), new THREE.Vector3(...d).normalize());

      const [box, tbox] = boxPair(rng);
      const hb = ray.intersectBox(box, new M.Vector3());
      const thb = tray.intersectBox(tbox, new THREE.Vector3());
      expect(hb === null).toBe(thb === null);
      if (hb && thb) expectClose(vec3(hb), vec3(thb), 1e-12, 'intersectBox');
      expect(ray.intersectsBox(box)).toBe(tray.intersectsBox(tbox));

      const c = rv(rng), r = range(rng, 0.5, 6);
      const hs = ray.intersectSphere(new M.Sphere(new M.Vector3(...c), r), new M.Vector3());
      const ths = tray.intersectSphere(new THREE.Sphere(new THREE.Vector3(...c), r), new THREE.Vector3());
      expect(hs === null).toBe(ths === null);
      if (hs && ths) expectClose(vec3(hs), vec3(ths), 1e-9, 'intersectSphere');

      const [a, b, t] = [rv(rng), rv(rng), rv(rng)];
      for (const cull of [false, true]) {
        const ht = ray.intersectTriangle(new M.Vector3(...a), new M.Vector3(...b), new M.Vector3(...t), cull, new M.Vector3());
        const tht = tray.intersectTriangle(new THREE.Vector3(...a), new THREE.Vector3(...b), new THREE.Vector3(...t), cull, new THREE.Vector3());
        expect(ht === null).toBe(tht === null);
        if (ht && tht) expectClose(vec3(ht), vec3(tht), 1e-9, 'intersectTriangle');
      }

      const op = new M.Vector3(), os = new M.Vector3(), top = new THREE.Vector3(), tos = new THREE.Vector3();
      const dsq = ray.distanceSqToSegment(new M.Vector3(...a), new M.Vector3(...b), op, os);
      const tdsq = tray.distanceSqToSegment(new THREE.Vector3(...a), new THREE.Vector3(...b), top, tos);
      expectClose([dsq, ...vec3(op), ...vec3(os)], [tdsq, ...vec3(top), ...vec3(tos)], 1e-9, 'distanceSqToSegment');
      expectClose(ray.distanceToPoint(new M.Vector3(...t)), tray.distanceToPoint(new THREE.Vector3(...t)), 1e-12, 'distanceToPoint');
    }
  });

  it('Triangle barycentrics, closest point, normal, area', () => {
    const rng = makeRng(32);
    for (let i = 0; i < N; i++) {
      const [a, b, c, p] = [rv(rng), rv(rng), rv(rng), rv(rng)];
      const tri = new M.Triangle(new M.Vector3(...a), new M.Vector3(...b), new M.Vector3(...c));
      const ttri = new THREE.Triangle(new THREE.Vector3(...a), new THREE.Vector3(...b), new THREE.Vector3(...c));
      expectClose(vec3(tri.closestPointToPoint(new M.Vector3(...p), new M.Vector3())), vec3(ttri.closestPointToPoint(new THREE.Vector3(...p), new THREE.Vector3())), 1e-9, 'closestPointToPoint');
      expectClose(vec3(tri.getNormal(new M.Vector3())), vec3(ttri.getNormal(new THREE.Vector3())), 1e-12, 'getNormal');
      expectClose(tri.getArea(), ttri.getArea(), 1e-12, 'getArea');
      const bc = tri.getBarycoord(new M.Vector3(...p), new M.Vector3());
      const tbc = ttri.getBarycoord(new THREE.Vector3(...p), new THREE.Vector3());
      if (bc && tbc) expectClose(vec3(bc), vec3(tbc), 1e-9, 'getBarycoord');
      expect(tri.containsPoint(new M.Vector3(...p))).toBe(ttri.containsPoint(new THREE.Vector3(...p)));
      expect(tri.isFrontFacing(new M.Vector3(0, 0, 1))).toBe(ttri.isFrontFacing(new THREE.Vector3(0, 0, 1)));
    }
  });

  it('Raycaster.setFromCamera matches three for perspective and orthographic cameras', () => {
    const persp = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 500);
    persp.position.set(3, -4, 5);
    persp.lookAt(0, 0, 0);
    persp.updateMatrixWorld();
    const ortho = new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 100);
    ortho.position.set(1, 2, 10);
    ortho.updateMatrixWorld();

    for (const cam of [persp, ortho]) {
      for (const [x, y] of [[0, 0], [0.5, -0.25], [-0.9, 0.8]]) {
        const rc = new M.Raycaster();
        rc.setFromCamera(new M.Vector2(x, y), cam);
        const trc = new THREE.Raycaster();
        trc.setFromCamera(new THREE.Vector2(x, y), cam);
        expectClose([...vec3(rc.ray.origin), ...vec3(rc.ray.direction)], [...vec3(trc.ray.origin), ...vec3(trc.ray.direction)], 1e-9, 'setFromCamera');
      }
    }
  });

  it('Raycaster.intersectObject drives three meshes and sorts by distance', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const near = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    const far = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    near.position.set(0, 0, -3);
    far.position.set(0, 0, -8);
    const group = new THREE.Group();
    group.add(far, near);
    group.updateMatrixWorld(true);

    const rc = new M.Raycaster(new M.Vector3(0, 0, 0), new M.Vector3(0, 0, -1));
    const hits = rc.intersectObject(group as unknown as M.Raycastable, true);
    const trc = new THREE.Raycaster(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1));
    const thits = trc.intersectObject(group, true);
    expect(hits.map((h) => h.distance)).toEqual(thits.map((h) => h.distance));
    expect(hits[0].object).toBe(near);
  });
});

describe('@math Color parity with three', () => {
  afterEach(() => {
    M.ColorManagement.enabled = true;
    THREE.ColorManagement.enabled = true;
  });

  it.each([true, false])('hex, style, HSL and sRGB conversions (color management %s)', (enabled) => {
    M.ColorManagement.enabled = enabled;
    THREE.ColorManagement.enabled = enabled;
    const rng = makeRng(enabled ? 41 : 42);
    const rgb = (c: { r: number; g: number; b: number }): number[] => [c.r, c.g, c.b];
    for (let i = 0; i < N; i++) {
      const hex = Math.floor(rng() * 0xffffff);
      const c = new M.Color(hex);
      const tc = new THREE.Color(hex);
      expectClose(rgb(c), rgb(tc), 1e-12, 'setHex');
      expect(c.getHex()).toBe(tc.getHex());
      expect(c.getHexString()).toBe(tc.getHexString());
      expect(c.getStyle()).toBe(tc.getStyle());

      const hsl = c.getHSL({ h: 0, s: 0, l: 0 });
      const thsl = tc.getHSL({ h: 0, s: 0, l: 0 });
      expectClose([hsl.h, hsl.s, hsl.l], [thsl.h, thsl.s, thsl.l], 1e-12, 'getHSL');

      const h = rng(), s = rng(), l = rng();
      expectClose(rgb(new M.Color().setHSL(h, s, l)), rgb(new THREE.Color().setHSL(h, s, l)), 1e-12, 'setHSL');
      expectClose(rgb(c.clone().offsetHSL(0.1, -0.2, 0.05)), rgb(tc.clone().offsetHSL(0.1, -0.2, 0.05)), 1e-9, 'offsetHSL');
      expectClose(rgb(c.clone().convertSRGBToLinear()), rgb(tc.clone().convertSRGBToLinear()), 1e-12, 'convertSRGBToLinear');
      expectClose(rgb(c.clone().convertLinearToSRGB()), rgb(tc.clone().convertLinearToSRGB()), 1e-12, 'convertLinearToSRGB');
      const other = new M.Color(Math.floor(rng() * 0xffffff));
      const tother = new THREE.Color(other.getHex());
      expectClose(rgb(c.clone().lerpHSL(other, 0.3)), rgb(tc.clone().lerpHSL(tother, 0.3)), 1e-9, 'lerpHSL');
    }
    for (const style of ['rgb(255, 0, 128)', 'rgb(10%, 20%, 30%)', 'hsl(120, 50%, 25%)', '#abc', '#a1b2c3', 'skyblue']) {
      expectClose(rgb(new M.Color().setStyle(style)), rgb(new THREE.Color().setStyle(style)), 1e-12, style);
    }
  });
});

describe('@math MathUtils parity with three', () => {
  it('matches three', () => {
    const rng = makeRng(51);
    for (let i = 0; i < N; i++) {
      const x = range(rng, -10, 10), a = range(rng, -5, 0), b = range(rng, 0.1, 5);
      expect(M.MathUtils.clamp(x, a, b)).toBe(THREE.MathUtils.clamp(x, a, b));
      expectClose(M.MathUtils.euclideanModulo(x, b), THREE.MathUtils.euclideanModulo(x, b), 1e-12, 'euclideanModulo');
      expectClose(M.MathUtils.smoothstep(x, a, b), THREE.MathUtils.smoothstep(x, a, b), 1e-12, 'smoothstep');
      expectClose(M.MathUtils.smootherstep(x, a, b), THREE.MathUtils.smootherstep(x, a, b), 1e-12, 'smootherstep');
      expectClose(M.MathUtils.inverseLerp(a, b, x), THREE.MathUtils.inverseLerp(a, b, x), 1e-12, 'inverseLerp');
      expectClose(M.MathUtils.damp(a, b, 3, 0.016), THREE.MathUtils.damp(a, b, 3, 0.016), 1e-12, 'damp');
      expectClose(M.MathUtils.pingpong(x, b), THREE.MathUtils.pingpong(x, b), 1e-12, 'pingpong');
      expect(M.MathUtils.ceilPowerOfTwo(b * 100)).toBe(THREE.MathUtils.ceilPowerOfTwo(b * 100));
      expect(M.MathUtils.floorPowerOfTwo(b * 100)).toBe(THREE.MathUtils.floorPowerOfTwo(b * 100));
    }
    M.MathUtils.seededRandom(1234);
    THREE.MathUtils.seededRandom(1234);
    expect(M.MathUtils.seededRandom()).toBe(THREE.MathUtils.seededRandom());
    expect(M.MathUtils.generateUUID()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
});
