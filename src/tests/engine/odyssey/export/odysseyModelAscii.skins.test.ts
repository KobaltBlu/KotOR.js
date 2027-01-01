/**
 * @jest-environment node
 *
 * What a model keeps when it is read from text and saved: which bones move a
 * skin, where its animations start, bump directions and small turns.
 */
import { describe, expect, it } from '@jest/globals';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import type { OdysseyModelNodeDangly } from '@engine/odyssey/OdysseyModelNodeDangly';
import type { OdysseyModelNodeMesh } from '@engine/odyssey/OdysseyModelNodeMesh';
import type { OdysseyModelNodeSkin } from '@engine/odyssey/OdysseyModelNodeSkin';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { nodesDepthFirst } from '@engine/odyssey/edit/editModelTree';
import { exportOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAscii';
import { parseOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAsciiParser';
import { animationRootOf } from '@engine/odyssey/matchClipBones';
import { quaternionToAxisAngleFromXYZW } from '@engine/odyssey/export/odysseyModelAsciiValues';

const shape = ['  verts 3', '    0 0 0', '    1 0 0', '    0 1 0', '  faces 1', '    0 1 2 1 0 1 2 0', '  tverts 3', '    0 0', '    1 0', '    0 1'];
const text = [
  'newmodel hero', 'setsupermodel hero NULL', 'headlink 1', 'beginmodelgeom hero', 'node dummy hero', '  parent NULL', 'endnode',
  // Listed so that a bone's place in the list isn't its place in the tree.
  'node dummy hips', '  parent hero', 'endnode', 'node dummy neck_g', '  parent hero', 'endnode', 'node dummy foot', '  parent hips', 'endnode',
  'node skin coat', '  parent hero', ...shape, '  weights 3', '    foot 1.0', '    neck_g 0.75 foot 0.25', '    neck_g 1.0',
  '  qbone_ref_inv 7', ...Array(7).fill('    1 0 0 0'), '  tbone_ref_inv 7', ...[0, 1, 2, 3, 4, 5, 6].map((i) => `    ${i} 0 0`), 'endnode',
  'node trimesh wall', '  parent hero', '  tangentspace 1', ...shape, 'endnode',
  'node danglymesh flag', '  parent hero', ...shape, '  constraints 3', '    0', '    128', '    255', 'endnode',
  'endmodelgeom hero', 'donemodel hero',
].join('\n');
const reread = (model: OdysseyModel) => {
  const { mdl, mdx } = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
  return OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
};
/** The bones that move each vertex, by name. */
function bonesOf(model: OdysseyModel): [string, number][][] {
  const skin = model.nodes.get('coat') as OdysseyModelNodeSkin, walk = nodesDepthFirst(model);
  return [0, 1, 2].map((v) => [0, 1, 2, 3].filter((k) => skin.weights[v * 4 + k] > 0).map((k) => [walk[skin.bone_parts[skin.boneIdx[v * 4 + k]]].name, skin.weights[v * 4 + k]]));
}
const bones = [[['foot', 1]], [['neck_g', 0.75], ['foot', 0.25]], [['neck_g', 1]]];

describe('a model saved from text', () => {
  const saved = reread(parseOdysseyModelAscii(text));

  it("finds a skin's bones by their place in the tree", () => {
    expect(nodesDepthFirst(saved).map((node) => node.name).slice(0, 4)).toEqual(['hero', 'hips', 'foot', 'neck_g']);
    expect(bonesOf(saved)).toEqual(bones);
    const skin = saved.nodes.get('coat') as OdysseyModelNodeSkin;
    expect(Array.from(skin.bone_mapping)).toEqual([-1, -1, 0, 1, -1, -1, -1]);
  });

  it('is lit from text as it is from the saved file', () => {
    const normals = (model: OdysseyModel) => Array.from((model.nodes.get('coat') as OdysseyModelNodeSkin).normals, (v) => Math.round(v * 1e5) / 1e5 + 0);
    const fromText = parseOdysseyModelAscii(text), written = OdysseyModelBinaryWriter.write(parseOdysseyModelAscii(text), { preferSourceMdl: false });
    expect(normals(fromText).some((v) => v !== 0)).toBe(true);
    expect(normals(fromText)).toEqual(normals(OdysseyModel.FromBuffers(written.mdl, written.mdx)));
  });

  it('is drawn from text as it is from the saved file', () => {
    const matrices = (model: OdysseyModel) => (model.nodes.get('coat') as OdysseyModelNodeSkin).bone_inverse_matrix.map((matrix) => matrix.elements.map((v) => Math.round(v * 1e5) / 1e5 + 0));
    expect(matrices(saved)).toHaveLength(7);
    expect(matrices(parseOdysseyModelAscii(text))).toEqual(matrices(saved));
  });

  it('names the same bones, each with its own place, when written as text again', () => {
    const again = reread(parseOdysseyModelAscii(exportOdysseyModelAscii(saved)));
    expect(bonesOf(again)).toEqual(bones);
    expect((again.nodes.get('coat') as OdysseyModelNodeSkin).bone_translations.map((place) => place.x)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("keeps each bone's place when the text lists a node's children in another order", () => {
    const model = reread(parseOdysseyModelAscii(text));
    const place = (of: OdysseyModel) => Object.fromEntries(nodesDepthFirst(of).map((node, i) => [node.name, (of.nodes.get('coat') as OdysseyModelNodeSkin).bone_translations[i].x]));
    const before = nodesDepthFirst(model), skin = model.nodes.get('coat') as OdysseyModelNodeSkin, rows = [...skin.bone_translations];
    const wanted = place(model);
    model.rootNode.children.reverse();
    skin.bone_translations = nodesDepthFirst(model).map((node) => rows[before.indexOf(node)]);
    expect(place(parseOdysseyModelAscii(exportOdysseyModelAscii(model)))).toEqual(wanted);
  });

  it("works out where a skin lies from its bones when the text doesn't say", () => {
    const placed = text.replace(/  [qt]bone_ref_inv 7\n(    .*\n){7}/g, '').replace('node dummy foot\n', 'node dummy foot\n  position 0 2 0\n').replace('node dummy hips\n', 'node dummy hips\n  position 5 0 0\n  orientation 0 0 1 1.5707963\n');
    const skin = reread(parseOdysseyModelAscii(placed)).nodes.get('coat') as OdysseyModelNodeSkin;
    // The foot stands at (3, 0, 0), a quarter turn round, so the skin's middle is 3 along its +y.
    const { x, y, z } = skin.bone_translations[2];
    expect([x, y, z].map((v) => Math.round(v * 1e4) / 1e4 + 0)).toEqual([0, 3, 0]);
    expect(Math.abs(skin.bone_quaternions[2].z)).toBeCloseTo(Math.SQRT1_2, 4);
  });

  it('starts its animations at the neck when it links to a head', () => {
    expect(animationRootOf(saved).name).toBe('neck_g');
    expect((saved.nodes.get('neck_g') as any).children).toEqual([]);
    expect(animationRootOf(reread(parseOdysseyModelAscii(text.replace('headlink 1', 'headlink 0')))).name).toBe('hero');
  });

  it('works out bump directions for a mesh that asks for them', () => {
    const wall = saved.nodes.get('wall') as OdysseyModelNodeMesh;
    const first = (values: ArrayLike<number>) => Array.from(values).slice(0, 3).map((v) => Math.round(v) + 0);
    expect([first(wall.tangent1.tangents), first(wall.tangent1.bitangents), first(wall.tangent1.normals)]).toEqual([[0, 1, 0], [-1, 0, 0], [0, 0, 1]]);
    expect((saved.nodes.get('flag') as OdysseyModelNodeMesh).tangent1?.normals?.length ?? 0).toBe(0);
  });

  it('gives a dangly mesh its second copy of the vertices', () => {
    expect((saved.nodes.get('flag') as OdysseyModelNodeDangly).danglyVec4).toEqual([0, 0, 0, 0, 1, 0, 0, 128, 0, 1, 0, 255]);
  });

  it('keeps a turn of a few hundredths of a degree', () => {
    const half = 0.0002, { ax, ay, az, angle } = quaternionToAxisAngleFromXYZW(0, 0, Math.sin(half), Math.cos(half));
    expect([ax, ay, az]).toEqual([0, 0, 1]);
    expect(angle).toBeCloseTo(half * 2, 8);
  });
});
