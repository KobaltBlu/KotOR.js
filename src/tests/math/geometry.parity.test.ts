/**
 * @math boxes, spheres, planes, rays, triangles, colours and MathUtils against
 * values recorded from three.js r186.
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import * as M from '@math';
import { golden } from '../helpers/golden';
import { expectClose, makeRng, range, vec3 } from './parity-helpers';

const N = 200;
const G = golden('geometry');

function rv(rng: () => number, s = 10): number[] {
  return [range(rng, -s, s), range(rng, -s, s), range(rng, -s, s)];
}

function randomBox(rng: () => number): M.Box3 {
  const a = rv(rng), b = rv(rng);
  return new M.Box3().setFromPoints([new M.Vector3(...a), new M.Vector3(...b)]);
}

const boxArr = (b: { min: M.Vector3Like; max: M.Vector3Like }): number[] => [...vec3(b.min), ...vec3(b.max)];

describe('@math Box3 / Sphere / Plane parity with three', () => {
  it('Box3 queries and transforms', () => {
    const rng = makeRng(21);
    for (let i = 0; i < N; i++) {
      const a = randomBox(rng);
      const b = randomBox(rng);
      const p = rv(rng, 12);
      const m = new M.Matrix4().makeRotationFromEuler(new M.Euler(...rv(rng, 3))).setPosition(...(rv(rng) as [number, number, number]));

      expect(a.intersectsBox(b)).toBe(G<any>());
      expect(a.containsPoint(new M.Vector3(...p))).toBe(G<any>());
      expectClose(a.distanceToPoint(new M.Vector3(...p)), G<any>(), 1e-12, 'distanceToPoint');
      expectClose(boxArr(a.clone().union(b)), G<any>(), 0, 'union');
      expectClose(boxArr(a.clone().intersect(b)), G<any>(), 0, 'intersect');
      expectClose(boxArr(a.clone().applyMatrix4(m)), G<any>(), 1e-12, 'applyMatrix4');
      expectClose(vec3(a.clampPoint(new M.Vector3(...p), new M.Vector3())), G<any>(), 0, 'clampPoint');

      const s = a.getBoundingSphere(new M.Sphere());
      expectClose([...vec3(s.center), s.radius], G<any>(), 1e-12, 'getBoundingSphere');

      const plane = new M.Plane().setFromNormalAndCoplanarPoint(new M.Vector3(...rv(rng)).normalize(), new M.Vector3(...rv(rng, 3)));
      expect(a.intersectsPlane(plane)).toBe(G<any>());
      expect(a.intersectsSphere(new M.Sphere(new M.Vector3(...p), 2))).toBe(G<any>());

      const tri = [rv(rng), rv(rng), rv(rng)];
      expect(a.intersectsTriangle(new M.Triangle(...tri.map((v) => new M.Vector3(...v)) as [M.Vector3, M.Vector3, M.Vector3])))
        .toBe(G<any>());
    }
    expect(new M.Box3().isEmpty()).toBe(G<any>());
    expect(new M.Box3().makeEmpty().getSize(new M.Vector3()).toArray()).toEqual([0, 0, 0]);
  });

  it('Sphere and Plane operations', () => {
    const rng = makeRng(22);
    for (let i = 0; i < N; i++) {
      const pts = Array.from({ length: 6 }, () => rv(rng));
      const s = new M.Sphere().setFromPoints(pts.map((p) => new M.Vector3(...p)));
      expectClose([...vec3(s.center), s.radius], G<any>(), 1e-12, 'Sphere.setFromPoints');

      const q = rv(rng, 20);
      s.expandByPoint(new M.Vector3(...q));
      expectClose([...vec3(s.center), s.radius], G<any>(), 1e-12, 'Sphere.expandByPoint');

      const [a, b, c] = [rv(rng), rv(rng), rv(rng)];
      const pl = new M.Plane().setFromCoplanarPoints(new M.Vector3(...a), new M.Vector3(...b), new M.Vector3(...c));
      expectClose([...vec3(pl.normal), pl.constant], G<any>(), 1e-12, 'Plane.setFromCoplanarPoints');

      const pt = rv(rng);
      expectClose(pl.distanceToPoint(new M.Vector3(...pt)), G<any>(), 1e-12, 'distanceToPoint');
      expectClose(vec3(pl.projectPoint(new M.Vector3(...pt), new M.Vector3())), G<any>(), 1e-12, 'projectPoint');

      const m = new M.Matrix4().makeRotationFromEuler(new M.Euler(...rv(rng, 3))).scale(new M.Vector3(1, 2, 0.5)).setPosition(1, 2, 3);
      const pl2 = pl.clone().applyMatrix4(m);
      expectClose([...vec3(pl2.normal), pl2.constant], G<any>(), 1e-9, 'Plane.applyMatrix4');

      const d = rv(rng, 30), e = rv(rng, 30);
      const hit = pl.intersectLine(new M.Line3(new M.Vector3(...d), new M.Vector3(...e)), new M.Vector3());
      const thitv = G<any>() as number[] | null;
      expect(hit === null).toBe(G<any>());
      if (hit && thitv) expectClose(vec3(hit), G<any>(), 1e-9, 'intersectLine');
    }
  });

  it('Line3 closest points and Line3.distanceSqToLine3', () => {
    const rng = makeRng(23);
    for (let i = 0; i < N; i++) {
      const [a, b, p] = [rv(rng), rv(rng), rv(rng)];
      const l = new M.Line3(new M.Vector3(...a), new M.Vector3(...b));
      expectClose(l.closestPointToPointParameter(new M.Vector3(...p), true), G<any>(), 1e-12, 'param');
      expectClose(vec3(l.closestPointToPoint(new M.Vector3(...p), true, new M.Vector3())), G<any>(), 1e-12, 'closestPointToPoint');
      expectClose(l.distance(), G<any>(), 1e-12, 'distance');
    }
  });
});

describe('@math Ray and Triangle parity with three', () => {
  it('Ray intersections and distances', () => {
    const rng = makeRng(31);
    for (let i = 0; i < N; i++) {
      const o = rv(rng, 15), d = rv(rng, 1);
      const ray = new M.Ray(new M.Vector3(...o), new M.Vector3(...d).normalize());

      const box = randomBox(rng);
      const hb = ray.intersectBox(box, new M.Vector3());
      const thbv = G<any>() as number[] | null;
      expect(hb === null).toBe(G<any>());
      if (hb && thbv) expectClose(vec3(hb), G<any>(), 1e-12, 'intersectBox');
      expect(ray.intersectsBox(box)).toBe(G<any>());

      const c = rv(rng), r = range(rng, 0.5, 6);
      const hs = ray.intersectSphere(new M.Sphere(new M.Vector3(...c), r), new M.Vector3());
      const thsv = G<any>() as number[] | null;
      expect(hs === null).toBe(G<any>());
      if (hs && thsv) expectClose(vec3(hs), G<any>(), 1e-9, 'intersectSphere');

      const [a, b, t] = [rv(rng), rv(rng), rv(rng)];
      for (const cull of [false, true]) {
        const ht = ray.intersectTriangle(new M.Vector3(...a), new M.Vector3(...b), new M.Vector3(...t), cull, new M.Vector3());
        const thtv = G<any>() as number[] | null;
        expect(ht === null).toBe(G<any>());
        if (ht && thtv) expectClose(vec3(ht), G<any>(), 1e-9, 'intersectTriangle');
      }

      const op = new M.Vector3(), os = new M.Vector3();
      const dsq = ray.distanceSqToSegment(new M.Vector3(...a), new M.Vector3(...b), op, os);
      expectClose([dsq, ...vec3(op), ...vec3(os)], G<any>(), 1e-9, 'distanceSqToSegment');
      expectClose(ray.distanceToPoint(new M.Vector3(...t)), G<any>(), 1e-12, 'distanceToPoint');
    }
  });

  it('Triangle barycentrics, closest point, normal, area', () => {
    const rng = makeRng(32);
    for (let i = 0; i < N; i++) {
      const [a, b, c, p] = [rv(rng), rv(rng), rv(rng), rv(rng)];
      const tri = new M.Triangle(new M.Vector3(...a), new M.Vector3(...b), new M.Vector3(...c));
      expectClose(vec3(tri.closestPointToPoint(new M.Vector3(...p), new M.Vector3())), G<any>(), 1e-9, 'closestPointToPoint');
      expectClose(vec3(tri.getNormal(new M.Vector3())), G<any>(), 1e-12, 'getNormal');
      expectClose(tri.getArea(), G<any>(), 1e-12, 'getArea');
      const bc = tri.getBarycoord(new M.Vector3(...p), new M.Vector3());
      const tbcv = G<any>() as number[] | null;
      if (bc && tbcv) expectClose(vec3(bc), G<any>(), 1e-9, 'getBarycoord');
      expect(tri.containsPoint(new M.Vector3(...p))).toBe(G<any>());
      expect(tri.isFrontFacing(new M.Vector3(0, 0, 1))).toBe(G<any>());
    }
  });

  it('Raycaster.setFromCamera matches three for perspective and orthographic cameras', () => {
    const recorded = G<any>() as { perspective: boolean; projection: number[]; projectionInverse: number[]; world: number[] }[];
    const cameras = recorded.map((c) => ({
      isPerspectiveCamera: c.perspective,
      isOrthographicCamera: !c.perspective,
      projectionMatrix: new M.Matrix4().fromArray(c.projection),
      projectionMatrixInverse: new M.Matrix4().fromArray(c.projectionInverse),
      matrixWorld: new M.Matrix4().fromArray(c.world),
    }));

    for (const cam of cameras) {
      for (const [x, y] of [[0, 0], [0.5, -0.25], [-0.9, 0.8]]) {
        const rc = new M.Raycaster();
        rc.setFromCamera(new M.Vector2(x, y), cam);
        expectClose([...vec3(rc.ray.origin), ...vec3(rc.ray.direction)], G<any>(), 1e-9, 'setFromCamera');
      }
    }
  });

  it('Raycaster.intersectObject walks children and sorts hits by distance', () => {
    const layers = { mask: 1, test: () => true };
    const target = (distance: number): M.Raycastable => ({
      layers, children: [],
      raycast: (_rc: M.Raycaster, hits: M.Intersection[]) => { hits.push({ distance, point: new M.Vector3(0, 0, -distance), object: target }); },
    });
    const far = target(8), near = target(3);
    const group = { layers, children: [far, near], raycast: () => undefined };
    const rc = new M.Raycaster(new M.Vector3(0, 0, 0), new M.Vector3(0, 0, -1));
    const hits = rc.intersectObject(group, true);
    expect(hits.map((h) => h.distance)).toEqual([3, 8]);
    expect(rc.intersectObject(group, false)).toEqual([]);
  });
});

describe('@math Color parity with three', () => {
  afterEach(() => {
    M.ColorManagement.enabled = true;
  });

  it.each([true, false])('hex, style, HSL and sRGB conversions (color management %s)', (enabled) => {
    M.ColorManagement.enabled = enabled;
    const rng = makeRng(enabled ? 41 : 42);
    const rgb = (c: { r: number; g: number; b: number }): number[] => [c.r, c.g, c.b];
    for (let i = 0; i < N; i++) {
      const hex = Math.floor(rng() * 0xffffff);
      const c = new M.Color(hex);
      expectClose(rgb(c), G<any>(), 1e-12, 'setHex');
      expect(c.getHex()).toBe(G<any>());
      expect(c.getHexString()).toBe(G<any>());
      expect(c.getStyle()).toBe(G<any>());

      const hsl = c.getHSL({ h: 0, s: 0, l: 0 });
      expectClose([hsl.h, hsl.s, hsl.l], G<any>(), 1e-12, 'getHSL');

      const h = rng(), s = rng(), l = rng();
      expectClose(rgb(new M.Color().setHSL(h, s, l)), G<any>(), 1e-12, 'setHSL');
      expectClose(rgb(c.clone().offsetHSL(0.1, -0.2, 0.05)), G<any>(), 1e-9, 'offsetHSL');
      expectClose(rgb(c.clone().convertSRGBToLinear()), G<any>(), 1e-12, 'convertSRGBToLinear');
      expectClose(rgb(c.clone().convertLinearToSRGB()), G<any>(), 1e-12, 'convertLinearToSRGB');
      const other = new M.Color(Math.floor(rng() * 0xffffff));
      expectClose(rgb(c.clone().lerpHSL(other, 0.3)), G<any>(), 1e-9, 'lerpHSL');
    }
    for (const style of ['rgb(255, 0, 128)', 'rgb(10%, 20%, 30%)', 'hsl(120, 50%, 25%)', '#abc', '#a1b2c3', 'skyblue']) {
      expectClose(rgb(new M.Color().setStyle(style)), G<any>(), 1e-12, style);
    }
  });
});

describe('@math MathUtils parity with three', () => {
  it('matches three', () => {
    const rng = makeRng(51);
    for (let i = 0; i < N; i++) {
      const x = range(rng, -10, 10), a = range(rng, -5, 0), b = range(rng, 0.1, 5);
      expect(M.MathUtils.clamp(x, a, b)).toBe(G<any>());
      expectClose(M.MathUtils.euclideanModulo(x, b), G<any>(), 1e-12, 'euclideanModulo');
      expectClose(M.MathUtils.smoothstep(x, a, b), G<any>(), 1e-12, 'smoothstep');
      expectClose(M.MathUtils.smootherstep(x, a, b), G<any>(), 1e-12, 'smootherstep');
      expectClose(M.MathUtils.inverseLerp(a, b, x), G<any>(), 1e-12, 'inverseLerp');
      expectClose(M.MathUtils.damp(a, b, 3, 0.016), G<any>(), 1e-12, 'damp');
      expectClose(M.MathUtils.pingpong(x, b), G<any>(), 1e-12, 'pingpong');
      expect(M.MathUtils.ceilPowerOfTwo(b * 100)).toBe(G<any>());
      expect(M.MathUtils.floorPowerOfTwo(b * 100)).toBe(G<any>());
    }
    M.MathUtils.seededRandom(1234);
    expect(M.MathUtils.seededRandom()).toBe(G<any>());
    expect(M.MathUtils.generateUUID()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
});
