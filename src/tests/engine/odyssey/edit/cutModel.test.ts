/**
 * @jest-environment node
 *
 * Cutting a model at a plane keeps one side: faces the plane crosses are
 * cut along it, with their texture coordinates carried over, and the
 * written model keeps the cut.
 */
import { describe, expect, it } from '@jest/globals';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { OdysseyModelNodeMesh } from '@engine/odyssey/OdysseyModelNodeMesh';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { cutModelAtPlane, modelExtent, nodeModelMatrix } from '@engine/odyssey/edit/cutModel';
import { buildTestModelBuffers } from '@/tests/helpers/testOdysseyModel';
import { Vector3 } from '@math';

// The quad spans x and y -1..1 in its own space; the node sits at (0.5, -0.25, 2)
// turned 90 degrees about x, so in the model it spans x -0.5..1.5 and z 1..3.
const files = buildTestModelBuffers({ name: 'm01aa_01a', meshName: 'floor', texture: 'lmy_floor' });
const open = () => OdysseyModel.FromBuffers(files.mdl, files.mdx);
const floorOf = (model: OdysseyModel) => model.nodes.get('floor') as OdysseyModelNodeMesh;
const reread = (model: OdysseyModel) => {
  const written = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
  return OdysseyModel.FromBuffers(written.mdl, written.mdx, { preserveSourceBinary: false });
};
const round = (v: number) => Math.round(v * 1e4) / 1e4 + 0;

/** Each vertex as [x, y, u, v] in the mesh's own space. */
const corners = (mesh: OdysseyModelNodeMesh) => Array.from({ length: mesh.verticesCount }, (_, i) => [
  round(mesh.vertices[i * 3]), round(mesh.vertices[i * 3 + 1]),
  round(mesh.tvectors[0][i * 2]), round(mesh.tvectors[0][i * 2 + 1]),
]);

describe('cutModelAtPlane', () => {
  it('places nodes in the model by their parents', () => {
    const p = new Vector3(1, 1, 0).applyMatrix4(nodeModelMatrix(floorOf(open())));
    expect([round(p.x), round(p.y), round(p.z)]).toEqual([1.5, -0.25, 3]);
    const extent = modelExtent(open())!;
    expect([extent.min.x, extent.max.x, extent.min.z, extent.max.z].map(round)).toEqual([-0.5, 1.5, 1, 3]);
  });

  it('cuts the faces the plane crosses and keeps the side asked for', () => {
    const model = open();
    // Bounds that hold the meshes are fitted to them again after the cut.
    Object.assign(model.modelHeader, { boundingMinX: -0.5, boundingMinY: -0.25, boundingMinZ: 1, boundingMaxX: 1.5, boundingMaxY: -0.25, boundingMaxZ: 3 });
    const result = cutModelAtPlane(model, { axis: 'x', position: 0.5, keep: 'below' });
    expect(result).toEqual({ cut: ['floor'], emptied: [], skipped: [] });
    const mesh = floorOf(model);
    // The two kept corners and three new ones along the cut, with texture coordinates halfway.
    expect(mesh.verticesCount).toBe(5);
    expect(mesh.faceCount).toBe(3);
    const cut = corners(mesh).filter(([x]) => x === 0);
    expect(cut.sort()).toEqual([[0, -1, 0.5, 0], [0, 0, 0.5, 0.5], [0, 1, 0.5, 1]]);
    expect(corners(mesh).every(([x]) => x <= 0)).toBe(true);
    expect(mesh._totalArea).toBeCloseTo(2);
    expect(mesh.boundingBox.max.x).toBeCloseTo(0);
    // The faces still face the way they did, and the new corners keep a unit normal.
    expect(Array.from(mesh.faceNormals).map(round)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    for (let i = 0; i < mesh.verticesCount; i++) {
      expect(Math.hypot(mesh.normals[i * 3], mesh.normals[i * 3 + 1], mesh.normals[i * 3 + 2])).toBeCloseTo(1);
    }
    expect(model.modelHeader.boundingMaxX).toBeCloseTo(0.5);
  });

  it('keeps the other side, along any axis', () => {
    const model = open();
    cutModelAtPlane(model, { axis: 'z', position: 2.5, keep: 'above' });
    const mesh = floorOf(model);
    // z in the model is y in the mesh's own space.
    expect(corners(mesh).every(([, y]) => y >= 0.5 - 1e-4)).toBe(true);
    expect(mesh._totalArea).toBeCloseTo(1);
  });

  it('empties a mesh wholly on the side cut away', () => {
    const model = open();
    const result = cutModelAtPlane(model, { axis: 'x', position: 10, keep: 'above' });
    expect(result.emptied).toEqual(['floor']);
    expect(floorOf(model).faceCount).toBe(0);
    expect(floorOf(model).verticesCount).toBe(0);
  });

  it('refuses a plane that cuts nothing, changing nothing', () => {
    const model = open();
    expect(() => cutModelAtPlane(model, { axis: 'x', position: 10, keep: 'below' })).toThrow(/Nothing lies/);
    expect(floorOf(model).faceCount).toBe(2);
  });

  it('leaves walkmeshes as they are', () => {
    const model = open();
    floorOf(model).nodeType |= OdysseyModelNodeType.AABB;
    expect(() => cutModelAtPlane(model, { axis: 'x', position: 0.5, keep: 'below' })).toThrow(/can't be cut: floor/);
    expect(floorOf(model).faceCount).toBe(2);
  });

  it('leaves a stock bounding box that never held the meshes', () => {
    const model = open();
    Object.assign(model.modelHeader, { boundingMinX: -5, boundingMinY: -5, boundingMinZ: -1, boundingMaxX: 0, boundingMaxY: 5, boundingMaxZ: 10 });
    cutModelAtPlane(model, { axis: 'x', position: 0.5, keep: 'below' });
    expect([model.modelHeader.boundingMinX, model.modelHeader.boundingMaxX]).toEqual([-5, 0]);
  });

  it('writes the cut model out', () => {
    const model = open();
    cutModelAtPlane(model, { axis: 'x', position: 0.5, keep: 'below' });
    const again = floorOf(reread(model));
    expect(again.verticesCount).toBe(5);
    expect(again.faceCount).toBe(3);
    expect(corners(again).sort()).toEqual(corners(floorOf(model)).sort());
  });
});
