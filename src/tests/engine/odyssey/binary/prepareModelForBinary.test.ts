import { describe, expect, it } from '@jest/globals';
import { OdysseyModelControllerType } from '@core/enums/odyssey/OdysseyModelControllerType';
import { OdysseyModelEngine } from '@core/enums/odyssey/OdysseyModelEngine';
import { OdysseyModelMDXFlag } from '@core/enums/odyssey/OdysseyModelMDXFlag';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { OdysseyModelNodeMesh } from '@engine/odyssey/OdysseyModelNodeMesh';
import type { OdysseyModelNode } from '@engine/odyssey/OdysseyModelNode';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { faceAdjacency, meshBounds, vertexNormals } from '@engine/odyssey/binary/deriveMeshGeometry';
import { prepareModelForBinary } from '@engine/odyssey/binary/prepareModelForBinary';
import { addTrack } from '@engine/odyssey/edit/editModelAnimation';
import { MDL_FN_PTR_K1_PC, MDL_FN_PTR_K2_PC } from '@engine/odyssey/binary/OdysseyModelBinaryLayout';
import { exportOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAscii';
import { parseOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAsciiParser';
import { buildTestModelBuffers, TEST_QUAD_FACES, TEST_QUAD_VERTICES } from '@/tests/helpers/testOdysseyModel';

const QUAD = buildTestModelBuffers({ name: 'test_panel', meshName: 'quad01' });

function firstMesh(model: OdysseyModel): OdysseyModelNodeMesh {
  let found: OdysseyModelNodeMesh | undefined;
  const walk = (node: OdysseyModelNode) => {
    if (!found && node instanceof OdysseyModelNodeMesh) found = node;
    node.children.forEach(walk);
  };
  walk(model.rootNode);
  return found!;
}

/** The quad, round-tripped through ASCII so nothing binary is left on it. */
function asciiQuad(): OdysseyModel {
  return parseOdysseyModelAscii(exportOdysseyModelAscii(OdysseyModel.FromBuffers(QUAD.mdl, QUAD.mdx)));
}

function quadMesh(): OdysseyModelNodeMesh {
  const mesh = Object.create(OdysseyModelNodeMesh.prototype) as OdysseyModelNodeMesh;
  mesh.vertices = new Float32Array(TEST_QUAD_VERTICES);
  mesh.faceIndices = new Uint16Array(TEST_QUAD_FACES);
  mesh.faceCount = 2;
  return mesh;
}

describe('deriveMeshGeometry', () => {
  it('gives the quad its bounds, centre, radius and area', () => {
    const bounds = meshBounds(quadMesh());
    expect(bounds.min).toEqual([-1, -1, 0]);
    expect(bounds.max).toEqual([1, 1, 0]);
    expect(bounds.average).toEqual([0, 0, 0]);
    expect(bounds.radius).toBeCloseTo(Math.SQRT2);
    expect(bounds.totalArea).toBeCloseTo(4);
  });

  it('takes the node origin into the box', () => {
    const mesh = quadMesh();
    mesh.vertices = new Float32Array([2, 2, 2, 3, 2, 2, 2, 3, 2]);
    mesh.faceIndices = new Uint16Array([0, 1, 2]);
    mesh.faceCount = 1;
    const bounds = meshBounds(mesh);
    expect(bounds.min).toEqual([0, 0, 0]);
    expect(bounds.max).toEqual([3, 3, 2]);
  });

  it('joins faces across a shared edge, even where the vertices are split', () => {
    expect(Array.from(faceAdjacency(quadMesh()))).toEqual([-1, 1, -1, -1, 0, -1]);

    // The same quad with the shared edge's vertices duplicated (a UV seam).
    const split = quadMesh();
    split.vertices = new Float32Array([...TEST_QUAD_VERTICES, 1, -1, 0, -1, 1, 0]);
    split.faceIndices = new Uint16Array([0, 1, 2, 3, 5, 4]);
    expect(Array.from(faceAdjacency(split))).toEqual([-1, 1, -1, -1, 0, -1]);
  });

  it('points the normals of a flat quad along its face', () => {
    const normals = Array.from(vertexNormals(quadMesh()));
    for (let i = 0; i < 4; i++) expect(normals.slice(i * 3, i * 3 + 3)).toEqual([0, 0, 1]);
  });

  it('keeps a hard edge between smoothing groups', () => {
    // Two faces folded 90 degrees along the x axis. The second face uses its
    // own copies (4, 5) of the fold's vertices 0 and 1.
    const mesh = quadMesh();
    mesh.vertices = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0]);
    mesh.faceIndices = new Uint16Array([0, 1, 2, 5, 4, 3]);
    mesh.faceCount = 2;
    const at = (normals: Float32Array, i: number) => Array.from(normals.slice(i * 3, i * 3 + 3));

    mesh.faceSmoothingGroups = new Uint32Array([1, 1]) as any;
    const smooth = at(vertexNormals(mesh), 0);
    expect(smooth[0]).toBeCloseTo(0);
    expect(smooth[1]).toBeCloseTo(Math.SQRT1_2);
    expect(smooth[2]).toBeCloseTo(Math.SQRT1_2);

    mesh.faceSmoothingGroups = new Uint32Array([1, 2]) as any;
    const hard = vertexNormals(mesh);
    expect(at(hard, 0)).toEqual([0, 0, 1]);
    expect(at(hard, 4)).toEqual([0, 1, 0]);
  });
});

describe('prepareModelForBinary', () => {
  it('leaves a model read from binary as it was', () => {
    const model = OdysseyModel.FromBuffers(QUAD.mdl, QUAD.mdx);
    const mesh = firstMesh(model);
    const before = { fp: model.geometryHeader.functionPointer0, stride: mesh.MDXDataSize, flags: mesh.MDXDataBitmap, normals: Array.from(mesh.normals) };
    prepareModelForBinary(model, OdysseyModelEngine.K2);
    expect(model.geometryHeader.functionPointer0).toBe(before.fp);
    expect(mesh.MDXDataSize).toBe(before.stride);
    expect(mesh.MDXDataBitmap).toBe(before.flags);
    expect(Array.from(mesh.normals)).toEqual(before.normals);
  });

  it('writes an ASCII model for the game asked for', () => {
    for (const [game, word] of [[OdysseyModelEngine.K1, MDL_FN_PTR_K1_PC], [OdysseyModelEngine.K2, MDL_FN_PTR_K2_PC]] as const) {
      const { mdl, mdx } = OdysseyModelBinaryWriter.write(asciiQuad(), { game });
      expect(new DataView(mdl.buffer, mdl.byteOffset).getUint32(12, true)).toBe(word);
      const reread = OdysseyModel.FromBuffers(mdl, mdx);
      expect(reread.engine).toBe(game);
      expect(Array.from(firstMesh(reread).vertices as Float32Array)).toEqual(TEST_QUAD_VERTICES);
    }
  });

  it('lays out the MDX row and derives what ASCII leaves out', () => {
    const model = asciiQuad();
    const mesh = firstMesh(model);
    mesh.normals = undefined as any;
    mesh.MDXDataSize = 0;
    prepareModelForBinary(model, OdysseyModelEngine.K1);
    expect(mesh.MDXDataBitmap & OdysseyModelMDXFlag.VERTEX).toBeTruthy();
    expect(mesh.MDXDataBitmap & OdysseyModelMDXFlag.NORMAL).toBeTruthy();
    expect(mesh.MDXDataBitmap & OdysseyModelMDXFlag.UV1).toBeTruthy();
    expect([mesh.MDXVertexOffset, mesh.MDXVertexNormalsOffset, mesh.MDXUVOffset1, mesh.MDXDataSize]).toEqual([0, 12, 24, 32]);
    expect(mesh.radius).toBeCloseTo(Math.SQRT2);
    expect(Array.from(mesh.faceAdjacent)).toEqual([-1, 1, -1, -1, 0, -1]);

    const { mdl, mdx } = OdysseyModelBinaryWriter.write(model);
    const reread = firstMesh(OdysseyModel.FromBuffers(mdl, mdx));
    expect(Array.from(reread.normals).slice(0, 3)).toEqual([0, 0, 1]);
    expect(reread.radius).toBeCloseTo(Math.SQRT2);
  });

  it('says how each mesh is drawn, as the games need', () => {
    const drawn = (mesh: OdysseyModelNodeMesh) => {
      const { offset, count, count2 } = mesh.InvertedCountArrayDefDuplicate;
      return { secondList: [offset | 0, count | 0, count2], kind: mesh.saberBytes, textures: mesh.textureCount };
    };
    const expected = { secondList: [-1, -1, 0], kind: [3, 0, 0, 0, 0, 0, 0, 0], textures: 1 };
    const { mdl, mdx } = OdysseyModelBinaryWriter.write(asciiQuad(), { game: OdysseyModelEngine.K1 });
    expect(drawn(firstMesh(OdysseyModel.FromBuffers(mdl, mdx)))).toEqual(expected);

    // A file written without them is put right when it is written again.
    const old = OdysseyModel.FromBuffers(mdl, mdx);
    Object.assign(firstMesh(old), { InvertedCountArrayDefDuplicate: { offset: 0, count: 0, count2: 0 }, saberBytes: new Array(8).fill(0), textureCount: 0 });
    const again = OdysseyModelBinaryWriter.write(old, { preferSourceMdl: false });
    expect(drawn(firstMesh(OdysseyModel.FromBuffers(again.mdl, again.mdx)))).toEqual(expected);
  });

  it('gives every node below the root a position and orientation key', () => {
    const model = asciiQuad();
    const mesh = firstMesh(model);
    mesh.controllers.delete(OdysseyModelControllerType.Position);
    mesh.controllers.delete(OdysseyModelControllerType.Orientation);
    const { mdl, mdx } = OdysseyModelBinaryWriter.write(model);
    const reread = OdysseyModel.FromBuffers(mdl, mdx);
    const types = [...firstMesh(reread).controllers.keys()];
    expect(types.slice(0, 2)).toEqual([OdysseyModelControllerType.Position, OdysseyModelControllerType.Orientation]);
    expect(reread.rootNode.controllers.size).toBe(0);
  });
});

describe('animated keys', () => {
  const MOVING = [
    'newmodel mover', 'setsupermodel mover null', 'classification effect', 'beginmodelgeom mover',
    'node dummy mover', '  parent NULL', 'endnode',
    'node dummy part', '  parent mover', '  position 2 0 1', 'endnode',
    'endmodelgeom mover',
    'newanim impact mover', '  length 1', '  transtime 0.25', '  animroot mover',
    '  node dummy mover', '    parent NULL', '  endnode',
    '  node dummy part', '    parent mover',
    '    positionkey 2', '      0 2 0 1', '      1 2 0 4',
    '    orientationkey 2', '      0 0 0 1 0', '      1 0 0 1 1.5',
    '    scalekey 2', '      0 1', '      1 2',
    '  endnode',
    'doneanim impact mover', 'donemodel mover',
  ].join('\n');
  const { Position, Orientation, Scale } = OdysseyModelControllerType;

  /** The marker each of a node's keys was written with. */
  function markers(node: OdysseyModelNode): Record<number, number | undefined> {
    return Object.fromEntries([...node.controllers.values()].map((c) => [c.type, c.supermodelLink]));
  }

  function written(model: OdysseyModel): OdysseyModel {
    const { mdl, mdx } = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
    return OdysseyModel.FromBuffers(mdl, mdx);
  }

  it('marks position and orientation keys of an animation as measured from rest, as the games do', () => {
    const model = written(parseOdysseyModelAscii(MOVING));
    const animated = model.animations[0].nodes.find((node) => node.name === 'part')!;
    expect(markers(animated as unknown as OdysseyModelNode)).toEqual({ [Position]: 16, [Orientation]: 28, [Scale]: -1 });
    expect(markers(model.nodes.get('part')!)).toEqual({ [Position]: -1, [Orientation]: -1 });
    expect(animated.controllers.get(Position)!.data.map((key) => key.z)).toEqual([0, 3]);
  });

  it('marks a track added to a model that was read from a binary', () => {
    const model = written(parseOdysseyModelAscii(MOVING));
    const node = model.animations[0].nodes.find((entry) => entry.name === 'mover')!;
    addTrack(model, model.animations[0], 'mover', Position);
    expect(node.controllers.get(Position)).toBeDefined();
    const again = written(model).animations[0].nodes.find((entry) => entry.name === 'mover')!;
    expect(again.controllers.get(Position)!.supermodelLink).toBe(16);
  });
});
