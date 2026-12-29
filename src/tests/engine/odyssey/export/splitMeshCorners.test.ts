/**
 * @jest-environment node
 *
 * Text models from other tools: UVs numbered apart from positions, faces in
 * no smoothing group, keys given by count, and clips naming each node's kind.
 */
import { describe, expect, it } from "@jest/globals";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import { clipMeshes } from "@engine/odyssey/binary/clipMeshes";
import { OdysseyModelBinaryWriter } from "@engine/odyssey/binary/OdysseyModelBinaryWriter";
import { exportOdysseyModelAscii } from "@engine/odyssey/export/odysseyModelAscii";
import { parseOdysseyModelAscii } from "@engine/odyssey/export/odysseyModelAsciiParser";
import { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNodeAnimMesh } from "@engine/odyssey/OdysseyModelNodeAnimMesh";
import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import type { OdysseyModelNodeSkin } from "@engine/odyssey/OdysseyModelNodeSkin";

/** A square of two triangles, with a UV row for each corner of each. */
const SQUARE = [
  'verts 4', '1 -1 0', '-1 -1 0', '1 1 0', '-1 1 0',
  'faces 2', '1 0 2 0 0 1 2 0', '3 1 2 0 3 4 5 0',
  'tverts 6', '0 0 0', '1 0 0', '1 1 0', '0 1 0', '0 0 0', '1 1 0',
];
/** Two triangles that meet along an edge, at a right angle. */
const fold = (group: number) => [
  'verts 4', '0 0 0', '1 0 0', '0 1 0', '0 0 1',
  'faces 2', `0 1 2 ${group} 0 1 2 0`, `0 3 1 ${group} 0 3 1 0`,
  'tverts 4', '0 0 0', '1 0 0', '0 1 0', '1 1 0',
];

function model(body: string[], clip: string[] = [], kind = 'trimesh', clipKind = kind): OdysseyModel {
  return parseOdysseyModelAscii([
    '# made elsewhere', 'filedependancy test.blend', 'newmodel probe', 'setsupermodel probe null', 'classification CHARACTER',
    'beginmodelgeom probe', 'node dummy probe', 'parent null', 'endnode',
    `node ${kind} part`, 'parent probe', 'wirecolor 1 1 1', 'bitmap grid', ...body, 'endnode',
    'endmodelgeom probe',
    'newanim default probe', 'length 2', 'transtime 0.25', 'animroot probe',
    'node dummy probe', 'parent null', 'endnode',
    `node ${clipKind} part`, 'parent probe', ...clip, 'endnode',
    'doneanim default probe', 'donemodel probe',
  ].join('\n'));
}

const part = <T extends OdysseyModelNodeMesh>(of: OdysseyModel) => of.nodes.get('part') as unknown as T;
const rounded = (values: ArrayLike<number>) => Array.from(values, (v) => Math.round(v * 1e4) / 1e4 + 0);
const binary = (of: OdysseyModel, game = OdysseyModelEngine.K1) => {
  const { mdl, mdx } = OdysseyModelBinaryWriter.write(of, { preferSourceMdl: false, game });
  return OdysseyModel.FromBuffers(mdl, mdx);
};
/** What each face corner holds, `width` floats of it. */
const atCorners = (mesh: OdysseyModelNodeMesh, values: ArrayLike<number>, width: number) =>
  Array.from(mesh.faceIndices, (v) => rounded(Array.from({ length: width }, (_, k) => values[v * width + k])));

describe('text models with UVs numbered apart', () => {
  it.each([OdysseyModelEngine.K1, OdysseyModelEngine.K2])('gives each corner its own UV (game %s)', (game) => {
    const text = model(SQUARE);
    for (const mesh of [part(text), part(binary(text, game))]) {
      // Six corners, of which two pairs are alike.
      expect(mesh.verticesCount).toBe(4);
      expect(atCorners(mesh, mesh.vertices, 3)).toEqual([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [-1, -1, 0], [1, 1, 0]]);
      expect(atCorners(mesh, mesh.tvectors[0], 2)).toEqual([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0], [1, 1]]);
      expect(rounded(mesh.normals)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
    }
  });

  it('splits a position its corners give different UVs', () => {
    const mesh = part(model(SQUARE.map((line) => line === '0 0 0' ? line : line.replace('3 1 2 0 3 4 5 0', '3 1 2 0 3 1 5 0'))));
    expect(mesh.verticesCount).toBe(5);
    expect(atCorners(mesh, mesh.tvectors[0], 2)[4]).toEqual([1, 0]);
  });

  it('takes a second UV set by its own indices', () => {
    const mesh = part(model([...SQUARE, 'texindices1 2', '0 0 0', '1 1 1', 'tverts1 2', '0.25 0', '0.75 0']));
    expect(atCorners(mesh, mesh.tvectors[1], 2)).toEqual([[0.25, 0], [0.25, 0], [0.25, 0], [0.75, 0], [0.75, 0], [0.75, 0]]);
  });

  it('keeps each vertex its weights', () => {
    const skin = part<OdysseyModelNodeSkin>(model([...SQUARE, 'weights 4', 'probe 0.1', 'probe 0.2', 'probe 0.3', 'probe 0.4'], [], 'skin', 'dummy'));
    expect(rounded(Array.from(skin.faceIndices, (v) => skin.weights[v * 4]))).toEqual([0.2, 0.1, 0.3, 0.4, 0.2, 0.3]);
  });

  it('leaves a mesh numbered together as it is', () => {
    const mesh = part(model(['verts 3', '0 0 0', '1 0 0', '0 1 0', 'faces 1', '2 0 1 1 2 0 1 0', 'tverts 3', '0 0', '0 0', '0 1']));
    expect(mesh.verticesCount).toBe(3);
    expect(Array.from(mesh.faceIndices)).toEqual([2, 0, 1]);
  });
});

describe('smoothing groups in text models', () => {
  it('keeps edges between faces in group 0 hard, and those that share a group soft', () => {
    const hard = part(model(fold(0)));
    expect(hard.verticesCount).toBe(6);
    expect(atCorners(hard, hard.normals, 3)).toEqual([...Array(3).fill([0, 0, 1]), ...Array(3).fill([0, 1, 0])]);
    const soft = part(binary(model(fold(1))));
    expect(atCorners(soft, soft.normals, 3).slice(0, 2)).toEqual([[0, 0.7071, 0.7071], [0, 0.7071, 0.7071]]);
  });

  it('keeps them through text and back', () => {
    const again = part(parseOdysseyModelAscii(exportOdysseyModelAscii(model(fold(0)))));
    expect(Array.from(again.faceSmoothingGroups!)).toEqual([0, 0]);
    expect(atCorners(part(binary(model(fold(0)))), part(binary(model(fold(0)))).normals, 3)[0]).toEqual([0, 0, 1]);
  });

  it("doesn't tell the game that a binary model holds groups", () => {
    const { mdl } = OdysseyModelBinaryWriter.write(model(fold(1)), { preferSourceMdl: false });
    // The file header, then the flag and whether fog reaches the model.
    expect(Array.from(mdl.slice(12 + 0x52, 12 + 0x54))).toEqual([0, 1]);
  });
});

describe('what a text model leaves out', () => {
  it("is as in the games' own models", () => {
    const { modelHeader } = model(['bitmap null', ...fold(1)]);
    const { boundingMinX, boundingMinZ, boundingMaxY, boundingMaxZ, radius, superModelName } = modelHeader;
    expect([boundingMinX, boundingMinZ, boundingMaxY, boundingMaxZ, radius, superModelName]).toEqual([-5, -1, 5, 10, 7, 'NULL']);
    expect(part(model(['bitmap null', ...fold(1)])).textureMap1).toBe('NULL');
  });
});

describe('clips in text models', () => {
  it('reads keys by count, and nodes of any kind', () => {
    const clip = model(SQUARE, ['positionkey 3', '0 0 0 0', '1 0 0 1', '2 0 0 0', 'alphakey 1', '0 0.5']).animations[0];
    const { controllers } = clip.nodes.find((n) => n.name === 'part')!;
    expect(controllers.get(OdysseyModelControllerType.Position)!.data.map((k: any) => [k.time, k.z])).toEqual([[0, 0], [1, 1], [2, 0]]);
    expect(controllers.get(OdysseyModelControllerType.Alpha)!.data.map((k: any) => k.value)).toEqual([0.5]);
    expect(clip.name).toBe('default');
  });

  it("moves an animated mesh's corners by the rows the text gives them", () => {
    const uvs = SQUARE.slice(9);
    const moved = uvs.map((row) => { const [u, v] = row.split(' ').map(Number); return `${u + 1} ${v} 0`; });
    const lifted = ['1 -1 0', '-1 -1 0', '1 1 0', '-1 1 5'];
    const samples = ['sampleperiod 2', 'animtverts 12', ...uvs, ...moved, 'animverts 8', ...SQUARE.slice(1, 5), ...lifted, 'endlist'];
    // With the mesh's shape again, as some tools write it, and without.
    for (const clip of [[...SQUARE, 'clipu 0.0', ...samples], samples]) {
      const text = model(SQUARE, clip, 'animmesh');
      for (const from of [text, binary(text), parseOdysseyModelAscii(exportOdysseyModelAscii(text))]) {
        const mesh = part<OdysseyModelNodeAnimMesh>(from);
        const [played] = clipMeshes(from.animations[0]);
        expect([played.positionFrames, played.uvFrames, played.verticesCount]).toEqual([2, 2, mesh.verticesCount]);
        const frame = (tracks: Float32Array, width: number, f: number) => Array.from(mesh.faceIndices, (v) => rounded(tracks.slice((v * 2 + f) * width, (v * 2 + f + 1) * width)));
        expect(frame(played.positionTracks, 3, 0)).toEqual(atCorners(mesh, mesh.vertices, 3));
        expect(frame(played.positionTracks, 3, 1).map((p) => p[2])).toEqual([0, 0, 0, 5, 0, 0]);
        expect(frame(played.uvTracks, 2, 1)).toEqual([[1, 0], [2, 0], [2, 1], [1, 1], [1, 0], [2, 1]]);
      }
    }
  });
});
