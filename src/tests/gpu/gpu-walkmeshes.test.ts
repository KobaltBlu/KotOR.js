import { describe, expect, it } from '@jest/globals';
import { walkmeshTriangles } from '@engine/render/gpu/GpuWalkmeshes';
import type { OdysseyWalkMesh } from '@engine/odyssey/OdysseyWalkMesh';

describe('walkmeshTriangles', () => {
  it('writes one coloured triangle per face in face order', () => {
    const wok = {
      vertices: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 1, y: 1, z: 2 }],
      faces: [
        { a: 0, b: 1, c: 2, color: { r: 1, g: 0, b: 0 } },
        { a: 1, b: 3, c: 2, color: { r: 0, g: 0, b: 1 } },
      ],
    } as unknown as OdysseyWalkMesh;
    const { positions, colors } = walkmeshTriangles(wok);
    expect(positions.length).toBe(18);
    expect(Array.from(positions.slice(9, 18))).toEqual([1, 0, 0, 1, 1, 2, 0, 1, 0]);
    expect(Array.from(colors.slice(0, 3))).toEqual([1, 0, 0]);
    expect(Array.from(colors.slice(15, 18))).toEqual([0, 0, 1]);
  });
});
