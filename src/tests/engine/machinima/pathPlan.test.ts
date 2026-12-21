/**
 * The camera track from above: path samples, cuts, key headings and the
 * walkable floor, for the studio's map.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { Quaternion, Vector3 } from '@math';
import { boundsOf, floorTriangles, headingOf, horizontalFov, keyHeading, samplePath, turnKeyTo } from '@engine/machinima/pathPlan';

const level = (yawDeg: number): [number, number, number, number] => {
  // A level camera turned yawDeg from facing +x: it looks down its -z, so start from a look along +x.
  const base = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -Math.PI / 2)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2));
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (yawDeg * Math.PI) / 180).multiply(base);
  return [q.x, q.y, q.z, q.w];
};

const key = (t: number, x: number, y: number, extra: Record<string, unknown> = {}) =>
  ({ t, pos: [x, y, 2], look: { quat: level(0) }, ...extra }) as any;

describe('samplePath', () => {
  it('has nothing to draw with fewer than two keys', () => {
    expect(samplePath(null)).toEqual([]);
    expect(samplePath({ version: 1, name: 'a', cameraKeys: [key(0, 0, 0)] } as any)).toEqual([]);
  });

  it('runs from each key to the next, ending on the keys', () => {
    const track = { version: 1, name: 'a', cameraKeys: [key(0, 0, 0), key(2, 10, 0), key(4, 10, 10)] } as any;
    const segments = samplePath(track);
    expect(segments).toHaveLength(2);
    const [first, second] = segments;
    expect(first.jump).toBe(false);
    expect(first.points.slice(0, 2)).toEqual([0, 0]);
    expect(first.points.slice(-2)).toEqual([10, 0]);
    expect(second.points.slice(-2)).toEqual([10, 10]);
    // Sampled along the way, not just the ends.
    expect(first.points.length).toBeGreaterThan(10);
  });

  it('marks a cut and a Hold key as a jump', () => {
    const cut = { version: 1, name: 'a', cameraKeys: [key(0, 0, 0), key(2, 5, 0), key(2, 20, 20), key(4, 25, 20)] } as any;
    expect(samplePath(cut).map((s) => s.jump)).toEqual([false, true, false]);
    const hold = { version: 1, name: 'a', cameraKeys: [key(0, 0, 0, { ease: 'hold' }), key(2, 5, 0)] } as any;
    expect(samplePath(hold)[0]).toMatchObject({ jump: true, points: [0, 0, 5, 0] });
  });
});

describe('headings', () => {
  it('reads which way a camera faces from its rotation', () => {
    const [x, y, z, w] = level(90);
    expect(headingOf(new Quaternion(x, y, z, w))).toBeCloseTo(Math.PI / 2, 4);
  });

  it('reads a key aimed at a point or a tag', () => {
    expect(keyHeading(key(0, 0, 0, { look: { point: [0, 5, 0] } }))).toBeCloseTo(Math.PI / 2, 5);
    const resolve = (tag: string) => (tag === 'bastila' ? new Vector3(-3, 0, 1.5) : undefined);
    expect(keyHeading(key(0, 0, 0, { look: { tag: 'bastila' } }), resolve)).toBeCloseTo(Math.PI, 5);
    expect(keyHeading(key(0, 0, 0, { look: { tag: 'nobody' } }), resolve)).toBeUndefined();
  });

  it('widens the view angle for a wide screen', () => {
    expect(horizontalFov(55, 1)).toBeCloseTo((55 * Math.PI) / 180, 5);
    expect(horizontalFov(55, 16 / 9)).toBeGreaterThan((55 * Math.PI) / 180);
  });
});

describe('floor and bounds', () => {
  it('keeps only walkable faces of each room', () => {
    const vertices = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 4 }, { x: 4, y: 4 }];
    const rooms = [
      { collisionManager: { walkmesh: { vertices, faces: [{ a: 0, b: 1, c: 2, walk: true }, { a: 1, b: 3, c: 2, walk: false }] } } },
      undefined,
      { collisionManager: {} },
    ];
    expect(Array.from(floorTriangles(rooms as any))).toEqual([0, 0, 4, 0, 0, 4]);
  });

  it('reads walkable from the surface material when the face has one', () => {
    const vertices = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }];
    const rooms = [{ collisionManager: { walkmesh: { vertices, faces: [
      { a: 0, b: 1, c: 2, walk: false, surfacemat: { walk: true } },
      { a: 0, b: 1, c: 2, walk: true, surfacemat: { walk: false } },
    ] } } }];
    expect(Array.from(floorTriangles(rooms as any))).toEqual([0, 0, 1, 0, 0, 1]);
  });

  it('bounds x, y pairs and grows existing bounds', () => {
    const b = boundsOf([1, 2, -3, 5]);
    expect(b).toEqual({ minX: -3, minY: 2, maxX: 1, maxY: 5 });
    expect(boundsOf([10, -1], b)).toEqual({ minX: -3, minY: -1, maxX: 10, maxY: 5 });
    expect(boundsOf([])).toBeUndefined();
  });
});

describe('turnKeyTo', () => {
  it('turns a fixed rotation about the vertical, keeping its tilt', () => {
    const tilted = new Quaternion(...level(0)).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.3));
    const k = key(0, 0, 0, { look: { quat: [tilted.x, tilted.y, tilted.z, tilted.w] } });
    const before = new Vector3(0, 0, -1).applyQuaternion(tilted);
    expect(turnKeyTo(k, Math.PI / 2)).toBe(true);
    expect(keyHeading(k)).toBeCloseTo(Math.PI / 2, 3);
    const q = k.look.quat as number[];
    const after = new Vector3(0, 0, -1).applyQuaternion(new Quaternion(q[0], q[1], q[2], q[3]));
    expect(after.z).toBeCloseTo(before.z, 3);
  });

  it('swings an aim point round the key at the same distance and height', () => {
    const k = key(0, 1, 1, { look: { point: [4, 1, 3] } });
    expect(turnKeyTo(k, Math.PI)).toBe(true);
    expect(k.look.point[0]).toBeCloseTo(-2, 3);
    expect(k.look.point[1]).toBeCloseTo(1, 3);
    expect(k.look.point[2]).toBe(3);
  });

  it('leaves a key aimed at a tag alone', () => {
    const k = key(0, 0, 0, { look: { tag: 'bastila' } });
    expect(turnKeyTo(k, 1)).toBe(false);
    expect(k.look).toEqual({ tag: 'bastila' });
  });
});
