import { describe, expect, it } from '@jest/globals';
import { Group, type Mesh } from '@gpu';
import { GpuWalkmeshes, walkmeshEdges, walkmeshTriangles } from '@engine/render/gpu/GpuWalkmeshes';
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

describe('walkmeshEdges', () => {
  const wok = {
    vertices: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 1, y: 1, z: 2 }],
    faces: [
      { a: 0, b: 1, c: 2, color: { r: 1, g: 0, b: 0 } },
      { a: 1, b: 3, c: 2, color: { r: 0, g: 0, b: 1 } },
    ],
  } as unknown as OdysseyWalkMesh;

  it('lists each edge once, the shared one with the first face that has it', () => {
    const { positions, colors } = walkmeshEdges(wok);
    // Two triangles sharing 1-2: five edges, two points each.
    expect(positions.length).toBe(5 * 2 * 3);
    expect(Array.from(positions.slice(6, 12))).toEqual([1, 0, 0, 0, 1, 0]);
    // Lighter than its face: red taken a third of the way to white.
    expect(colors[0]).toBe(1);
    expect(colors[1]).toBeCloseTo(0.35);
    expect(colors[2]).toBeCloseTo(0.35);
    expect(colors[6 * 3 + 2]).toBe(1);
  });

  it('draws the edges with the walkmesh only while asked, and never picks them', () => {
    const parent = new Group();
    const walkmeshes = new GpuWalkmeshes(parent);
    const view = { wok, opacity: 0.3, visible: true, edges: false };
    walkmeshes.sync([view]);
    const fill = parent.children[0];
    expect(fill.children.length).toBe(0);
    walkmeshes.sync([{ ...view, edges: true }]);
    const edges = fill.children[0] as Mesh;
    expect(edges.topology).toBe('line-list');
    expect(edges.pickable).toBe(false);
    expect(edges.visible).toBe(true);
    walkmeshes.sync([view]);
    expect(edges.visible).toBe(false);
  });
});
