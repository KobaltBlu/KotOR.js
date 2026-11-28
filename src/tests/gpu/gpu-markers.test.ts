import { describe, expect, it } from '@jest/globals';
import { Group } from '@gpu';
import { GpuMarkers, sphereGeometryData } from '@engine/render/gpu/GpuMarkers';

describe('sphereGeometryData', () => {
  it('puts every vertex on the unit sphere with in-range indices', () => {
    const { positions, normals, index } = sphereGeometryData(8, 6);
    const count = positions.length / 3;
    expect(count).toBe(9 * 7);
    for (let i = 0; i < count; i++) {
      expect(Math.hypot(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])).toBeCloseTo(1, 5);
    }
    expect(Array.from(normals)).toEqual(Array.from(positions));
    // Pole rows contribute one triangle per segment, the rest two.
    expect(index.length).toBe((8 * 2 + 8 * 2 * 4) * 3);
    expect(Math.max(...index)).toBeLessThan(count);
  });
});

describe('GpuMarkers', () => {
  it('keeps one mesh per key, follows position and colour, and drops unseen markers', () => {
    const parent = new Group();
    const markers = new GpuMarkers(parent);
    const a = {}, b = {};
    markers.sync([
      { key: a, position: { x: 1, y: 2, z: 3 }, radius: 0.5, color: 0xff0000 },
      { key: b, position: { x: 0, y: 0, z: 0 }, radius: 1, color: 0x00ff00, opacity: 0.5 },
    ]);
    expect(parent.children.length).toBe(2);
    const meshA = parent.children.find((m) => markers.keyOf(m) === a)!;
    expect(meshA.position.toArray()).toEqual([1, 2, 3]);
    expect(meshA.scale.x).toBe(0.5);
    const meshB = parent.children.find((m) => markers.keyOf(m) === b)! as unknown as { material: { transparent: boolean; opacity: number } };
    expect(meshB.material.transparent).toBe(true);
    expect(meshB.material.opacity).toBe(0.5);

    markers.sync([{ key: a, position: { x: 4, y: 5, z: 6 }, radius: 0.5, color: 0xff0000 }]);
    expect(parent.children.length).toBe(1);
    expect(parent.children[0]).toBe(meshA);
    expect(meshA.position.toArray()).toEqual([4, 5, 6]);
    markers.clear();
    expect(parent.children.length).toBe(0);
  });
});
