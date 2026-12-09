/**
 * @jest-environment node
 *
 * Changing a mesh's geometry keeps what the file stores beside it (face
 * planes and neighbours, bounds, centre, radius, area, the AABB tree) in
 * step, and the written model keeps the change.
 */
import { describe, expect, it } from '@jest/globals';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { OdysseyModelNodeMesh } from '@engine/odyssey/OdysseyModelNodeMesh';
import { OdysseyModelNodeAABB } from '@engine/odyssey/OdysseyModelNodeAABB';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import {
  centerMeshPivot, flipFaces, rebuildAabbTree, recalculateNormals, refreshMeshData, scaleMesh,
} from '@engine/odyssey/edit/editModelGeometry';
import { addNode } from '@engine/odyssey/edit/editModelTree';
import { buildTestModelBuffers } from '@/tests/helpers/testOdysseyModel';

const files = buildTestModelBuffers({ name: 'm01aa_01a', meshName: 'floor', texture: 'lmy_floor' });
const open = () => OdysseyModel.FromBuffers(files.mdl, files.mdx);
const floorOf = (model: OdysseyModel) => model.nodes.get('floor') as OdysseyModelNodeMesh;
const reread = (model: OdysseyModel) => {
  const written = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
  return OdysseyModel.FromBuffers(written.mdl, written.mdx, { preserveSourceBinary: false });
};
const round = (values: ArrayLike<number>) => Array.from(values, (v) => Math.round(v * 1e4) / 1e4 + 0);

describe('editModelGeometry', () => {
  it('works out face planes, neighbours, bounds, centre, radius and area', () => {
    const mesh = floorOf(open());
    mesh.faceNormals.fill(0);
    mesh.faceAdjacent.fill(7);
    refreshMeshData(mesh);
    expect(round(mesh.faceNormals)).toEqual([0, 0, 1, 0, 0, 1]);
    expect(round(mesh.faceDistances)).toEqual([0, 0]);
    // The two faces meet across the 1-2 side: the first's side 1, the second's side 1.
    expect(Array.from(mesh.faceAdjacent)).toEqual([-1, 1, -1, -1, 0, -1]);
    expect(mesh._totalArea).toBeCloseTo(4);
    expect(mesh.radius).toBeCloseTo(Math.SQRT2);
    expect([mesh.boundingBox.min.x, mesh.boundingBox.max.y]).toEqual([-1, 1]);
  });

  it('flips faces and the written model keeps them flipped', () => {
    const model = open();
    flipFaces(floorOf(model));
    const again = floorOf(reread(model));
    expect(Array.from(again.faceIndices)).toEqual([0, 2, 1, 3, 1, 2]);
    expect(round(again.faceNormals)).toEqual([0, 0, -1, 0, 0, -1]);
    expect(round(again.normals.slice(0, 3))).toEqual([0, 0, -1]);
  });

  it('works out vertex normals again from the faces', () => {
    const mesh = floorOf(open());
    mesh.normals.fill(0);
    mesh.normals[0] = 1;
    recalculateNormals(mesh);
    expect(round(mesh.normals)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  });

  it('scales a mesh, turning mirrored faces back the right way', () => {
    const model = open();
    const mesh = floorOf(model);
    scaleMesh(mesh, { x: 2, y: 1, z: 1 });
    expect([mesh.boundingBox.min.x, mesh.boundingBox.max.x]).toEqual([-2, 2]);
    expect(mesh._totalArea).toBeCloseTo(8);
    scaleMesh(mesh, { x: -1, y: 1, z: 1 });
    expect(round(mesh.faceNormals)).toEqual([0, 0, 1, 0, 0, 1]);
    expect(() => scaleMesh(mesh, { x: 0, y: 1, z: 1 })).toThrow();
    const again = floorOf(reread(model));
    expect(again.boundingBox.max.x).toBeCloseTo(2);
  });

  it('moves the pivot to the centre without moving the mesh or its children', () => {
    const model = open();
    const mesh = floorOf(model);
    for (let i = 0; i < mesh.vertices.length; i += 3) mesh.vertices[i] += 1; // the quad now spans x 0..2
    const child = addNode(model, mesh, 'dummy', 'marker');
    child.position.set(0, 0, 0);
    const before = { ...mesh.position };
    const offset = centerMeshPivot(mesh);
    expect([offset.x, offset.y, offset.z]).toEqual([1, 0, 0]);
    expect(mesh.boundingBox.min.x).toBeCloseTo(-1);
    // The node turns 90 degrees about x, which leaves an x offset as it is.
    expect(mesh.position.x).toBeCloseTo(before.x + 1);
    expect(mesh.position.y).toBeCloseTo(before.y);
    expect(model.nodes.get('marker')!.position.x).toBeCloseTo(-1);
  });

  it('builds an AABB tree whose boxes hold their faces', () => {
    const mesh = floorOf(open());
    Object.setPrototypeOf(mesh, OdysseyModelNodeAABB.prototype);
    const aabb = mesh as unknown as OdysseyModelNodeAABB;
    rebuildAabbTree(aabb);
    const root = aabb.rootAABBNode;
    expect([root.box.min.x, root.box.min.y, root.box.max.x, root.box.max.y]).toEqual([-1, -1, 1, 1]);
    expect(root.faceIdx).toBe(-1);
    const leaves = [root.leftNode!, root.rightNode!];
    expect(leaves.map((l) => l.faceIdx).sort()).toEqual([0, 1]);
    // The first face's centre is lower along x, the longest side, so it comes first.
    expect(leaves[0].faceIdx).toBe(0);
    expect(leaves.every((l) => l.mostSignificantPlane === 0)).toBe(true);
  });
});
