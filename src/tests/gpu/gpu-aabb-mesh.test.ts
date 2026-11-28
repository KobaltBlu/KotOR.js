import { describe, expect, it } from '@jest/globals';
import { aabbTriangles } from '@engine/render/gpu/GpuAabbMesh';
import { OdysseyWalkMesh } from '@engine/odyssey/OdysseyWalkMesh';

describe('MDL walkmesh (AABB) node meshes', () => {
  const vertices = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0];

  it('expands typed faces with their surface colours', () => {
    const { positions, colors } = aabbTriangles({
      vertices, faceCount: 2, faceIndices: [0, 1, 2, 1, 3, 2], faceMaterialIndices: [1, 3],
    });
    expect(Array.from(positions.subarray(9, 18))).toEqual([1, 0, 0, 1, 1, 0, 0, 1, 0]);
    const first = OdysseyWalkMesh.colorForMaterialIndex(1), second = OdysseyWalkMesh.colorForMaterialIndex(3);
    expect(colors[0]).toBeCloseTo(first.r);
    expect(colors[8]).toBeCloseTo(first.b);
    expect(colors[9]).toBeCloseTo(second.r);
  });

  it('falls back to parsed faces', () => {
    const { positions } = aabbTriangles({ vertices, faces: [{ a: 3, b: 2, c: 1, materialIndex: 0 }] });
    expect(Array.from(positions)).toEqual([1, 1, 0, 0, 1, 0, 1, 0, 0]);
  });

  it('is empty without faces', () => {
    expect(aabbTriangles({ vertices }).positions.length).toBe(0);
  });
});
