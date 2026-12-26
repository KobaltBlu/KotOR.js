/**
 * A caster is left out of a shadow map only when none of it can land there,
 * and those with one pipeline are drawn together.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { Matrix4, Sphere, Vector3, Vector4 } from '@math';
import { ShadowCasters } from '@gpu/render/ShadowCasters';
import { fitShadowCamera } from '@engine/render/gpu/GpuShadowLights';

const random = (() => { let seed = 23; return () => (seed = (seed * 16807) % 2147483647) / 2147483647; })();
const between = (a: number, b: number) => a + (b - a) * random();

const mapsOf = (matrices: Matrix4[]) => ({ count: matrices.length, viewProjection: (map: number) => new Float32Array(matrices[map].elements) });
const listed = <T>(casters: ShadowCasters<T>, map: number) => casters.groups(map).flatMap((list) => [...list]);

/** True when the GPU may draw some of a triangle: its corners are not all past one clip plane. */
function mayDraw(corners: Vector3[], matrix: Matrix4): boolean {
  const clip = corners.map((c) => new Vector4(c.x, c.y, c.z, 1).applyMatrix4(matrix));
  const past: ((p: Vector4) => boolean)[] = [
    (p) => p.x < -p.w, (p) => p.x > p.w, (p) => p.y < -p.w, (p) => p.y > p.w, (p) => p.z < 0, (p) => p.z > p.w,
  ];
  return !past.some((test) => clip.every(test));
}

describe('ShadowCasters', () => {
  it('leaves out only what cannot land in a map', () => {
    let left = 0, kept = 0;
    const casters = new ShadowCasters<Vector3[]>();
    for (let round = 0; round < 200; round++) {
      const focus = new Vector3(between(-50, 50), between(-50, 50), between(-5, 5));
      // A lamp's perspective map and a sun's orthographic one.
      const lights = [between(4, 40), 500].map((radius) => fitShadowCamera(
        new Vector3(focus.x + between(-10, 10), focus.y + between(-10, 10), focus.z + between(2, 20)), radius, focus, new Matrix4()).viewProjection);
      casters.begin(mapsOf(lights));
      const all: Vector3[][] = [];
      for (let i = 0; i < 40; i++) {
        const center = new Vector3(focus.x + between(-60, 60), focus.y + between(-60, 60), focus.z + between(-20, 40)), radius = between(0.1, 8);
        // Corners on the sphere itself: its bounds are as tight as they get.
        const corners = [0, 1, 2].map(() => new Vector3(between(-1, 1), between(-1, 1), between(-1, 1)).normalize().multiplyScalar(radius).add(center));
        all.push(corners);
        casters.add(corners, i % 3, new Sphere(center, radius));
      }
      lights.forEach((matrix, map) => {
        const drawn = new Set(listed(casters, map));
        for (const corners of all) {
          if (drawn.has(corners)) kept++;
          else { left++; expect(mayDraw(corners, matrix)).toBe(false); }
        }
      });
    }
    expect(left).toBeGreaterThan(1000);
    expect(kept).toBeGreaterThan(1000);
  });

  it('groups by pipeline, tests each map by itself and draws unbounded casters in all', () => {
    const at = (x: number) => fitShadowCamera(new Vector3(x, 0, 10), 10, new Vector3(x, 0, 0), new Matrix4()).viewProjection;
    const casters = new ShadowCasters<string>();
    casters.begin(mapsOf([at(0), at(500)]));
    casters.add('a', 2, new Sphere(new Vector3(0, 0, 0), 1));
    casters.add('b', 0, new Sphere(new Vector3(500, 0, 0), 1));
    casters.add('c', 0, null);
    casters.add('d', 2, new Sphere(new Vector3(1, 0, 0), 1));
    casters.add('e', 0, new Sphere(new Vector3(0, 0, 1), 1));
    casters.add('f', 1, new Sphere(new Vector3(-300, 0, 0), 1));
    expect(listed(casters, 0)).toEqual(['c', 'e', 'a', 'd']);
    expect(listed(casters, 1)).toEqual(['b', 'c']);
    casters.begin(mapsOf([at(500)]));
    casters.add('a', 2, new Sphere(new Vector3(0, 0, 0), 1));
    casters.add('b', 0, new Sphere(new Vector3(500, 0, 0), 1));
    expect(listed(casters, 0)).toEqual(['b']);
    // A map whose light moved is judged by where it is now, and one that comes back empty starts empty.
    casters.begin(mapsOf([at(0), at(500)]));
    casters.add('a', 2, new Sphere(new Vector3(0, 0, 0), 1));
    casters.add('b', 0, new Sphere(new Vector3(500, 0, 0), 1));
    expect([listed(casters, 0), listed(casters, 1)]).toEqual([['a'], ['b']]);
    casters.begin(mapsOf([at(0)]));
    casters.begin(mapsOf([at(0), at(0)]));
    expect([listed(casters, 0), listed(casters, 1)]).toEqual([[], []]);
    casters.begin(mapsOf([]));
    expect(casters.wanted).toBe(false);
    casters.add('c', 0, null);
    expect(listed(casters, 0)).toEqual([]);
  });
});
