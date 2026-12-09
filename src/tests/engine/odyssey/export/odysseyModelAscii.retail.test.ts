import { describe, expect, it } from '@jest/globals';
import { OdysseyModelMDXFlag } from '@core/enums/odyssey/OdysseyModelMDXFlag';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { prepareModelForBinary } from '@engine/odyssey/binary/prepareModelForBinary';
import { OdysseyModelNodeAABB } from '@engine/odyssey/OdysseyModelNodeAABB';
import { OdysseyModelNodeAnimMesh } from '@engine/odyssey/OdysseyModelNodeAnimMesh';
import { OdysseyModelNodeLight } from '@engine/odyssey/OdysseyModelNodeLight';
import type { OdysseyModelNodeMesh } from '@engine/odyssey/OdysseyModelNodeMesh';
import { OdysseyModelNodeSaber } from '@engine/odyssey/OdysseyModelNodeSaber';
import { OdysseyModelNodeSkin } from '@engine/odyssey/OdysseyModelNodeSkin';
import { exportOdysseyModelAscii, prepareFloat } from '@engine/odyssey/export/odysseyModelAscii';
import { aabbSplitFlags, parseOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAsciiParser';

const NL = String.fromCharCode(10);

/** A model with a root dummy and one node of the given kind and body. */
function asciiModel(kind: string, body: string[]): string {
  return [
    'newmodel probe',
    'setsupermodel probe null',
    'classification character',
    'beginmodelgeom probe',
    'node dummy probe',
    '  parent NULL',
    'endnode',
    `node ${kind} part`,
    '  parent probe',
    ...body.map((line) => '  ' + line),
    'endnode',
    'endmodelgeom probe',
    'donemodel probe',
  ].join(NL);
}

const TRIANGLE = [
  'verts 3',
  '  0 0 0',
  '  1 0 0',
  '  0 1 0',
  'faces 1',
  '  0 1 2  1  0 1 2  0',
];

function part<T = OdysseyModelNodeMesh>(model: OdysseyModel): T {
  return model.nodes.get('part') as unknown as T;
}

/** Parse, export, and parse again. */
function roundTrip(text: string): { first: OdysseyModel; exported: string; second: OdysseyModel } {
  const first = parseOdysseyModelAscii(text);
  const exported = exportOdysseyModelAscii(first);
  return { first, exported, second: parseOdysseyModelAscii(exported) };
}

describe('ASCII models as the game reads them', () => {
  it('reads bitmap and texture0 as the first texture and texture1 as the lightmap', () => {
    for (const first of ['bitmap', 'texture0']) {
      const { first: model, exported, second } = roundTrip(asciiModel('trimesh', [...TRIANGLE, `${first} wall01`, 'texture1 wall01_lm']));
      expect([part(model).textureMap1, part(model).textureMap2]).toEqual(['wall01', 'wall01_lm']);
      expect(exported).toMatch(/bitmap wall01\r\n\s+texture1 wall01_lm/);
      expect(exported).not.toMatch(/bitmap2|texture0/);
      expect([part(second).textureMap1, part(second).textureMap2]).toEqual(['wall01', 'wall01_lm']);
    }
  });

  it('keeps the third and fourth textures under names the game skips', () => {
    const { exported, second } = roundTrip(asciiModel('trimesh', [...TRIANGLE, 'bitmap a', 'texture2 c', 'texture3 d']));
    expect(exported).toMatch(/texture2 c/);
    expect([part(second).textureMap1, part(second).textureMap3, part(second).textureMap4]).toEqual(['a', 'c', 'd']);
  });

  it('keeps transparencyhint as a number', () => {
    const { exported, second } = roundTrip(asciiModel('trimesh', [...TRIANGLE, 'transparencyhint 2']));
    expect(exported).toMatch(/transparencyhint 2/);
    expect(part(second).transparencyHintValue).toBe(2);
    expect(part(second).transparencyHint).toBe(true);
  });

  it('writes and reads vertex colors, but leaves them out of the MDX as the game does', () => {
    const { exported, second } = roundTrip(asciiModel('trimesh', [...TRIANGLE, 'colors 3', '  1 0 0', '  0 1 0', '  0 0 1']));
    expect(exported).toMatch(/colors 3/);
    expect(Array.from(part(second).colors)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);

    OdysseyModelBinaryWriter.write(second);
    const mesh = part(second);
    expect(mesh.MDXDataBitmap & OdysseyModelMDXFlag.COLOR).toBe(0);
    expect(mesh.MDXVertexColorsOffset).toBe(-1);
    expect(mesh.MDXDataSize).toBe(24);
  });

  it('keeps a binary mesh\'s vertex colors as red, green and blue bytes', () => {
    const model = parseOdysseyModelAscii(asciiModel('trimesh', [...TRIANGLE, 'colors 3', '  1 0 0', '  0 0.5 0', '  0 0 0.25']));
    prepareModelForBinary(model);
    const mesh = part(model);
    // A colour slot after the position and normal, as a binary file may have.
    mesh.MDXVertexColorsOffset = 24;
    mesh.MDXDataSize = 28;
    const { mdl, mdx } = OdysseyModelBinaryWriter.write(model);
    const at = mesh.MDXNodeDataOffset | 0;
    expect(Array.from(mdx.subarray(at + 24, at + 27))).toEqual([255, 0, 0]);
    expect(Array.from(mdx.subarray(at + 28 + 24, at + 28 + 27))).toEqual([0, 128, 0]);

    const back = part(OdysseyModel.FromBuffers(mdl, mdx));
    expect(back.MDXVertexColorsOffset).toBe(24);
    expect(Array.from(back.colors).map((c) => Math.round(c * 255))).toEqual([255, 0, 0, 0, 128, 0, 0, 0, 64]);
  });

  it('names the light flare flag as the game does', () => {
    for (const word of ['generateflare', 'flare']) {
      const model = parseOdysseyModelAscii(asciiModel('light', [`${word} 1`, 'isdynamic 1']));
      const light = part<OdysseyModelNodeLight>(model);
      expect([light.generateFlareFlag, light.dynamicFlag]).toEqual([1, 1]);
      expect(exportOdysseyModelAscii(model)).toMatch(/generateflare 1/);
    }
  });

  it('keeps an animmesh and its samples', () => {
    const { first, exported, second } = roundTrip(asciiModel('animmesh', [
      ...TRIANGLE,
      'sampleperiod 0.25',
      'animverts 2',
      '  1 2 3',
      '  4 5 6',
      'animtverts 1',
      '  0.5 0.5 0',
    ]));
    expect(part(first)).toBeInstanceOf(OdysseyModelNodeAnimMesh);
    expect(exported).toMatch(/node animmesh part/);
    const mesh = part<OdysseyModelNodeAnimMesh>(second);
    expect(mesh).toBeInstanceOf(OdysseyModelNodeAnimMesh);
    expect(mesh.nodeType & OdysseyModelNodeType.Anim).toBeTruthy();
    expect(mesh.samplePeriod).toBe(0.25);
    expect(mesh.animVerts).toEqual([[1, 2, 3], [4, 5, 6]]);
    expect(mesh.animTVerts).toEqual([[0.5, 0.5, 0]]);
  });

  it('keeps a skin\'s bind pose and bone constants', () => {
    const { exported, second } = roundTrip(asciiModel('skin', [
      ...TRIANGLE,
      'weights 3',
      '  probe 1.0',
      '  probe 1.0',
      '  probe 1.0',
      'qbone_ref_inv 2',
      '  0 0 0 0',
      '  0 0 1 1.5707964',
      'tbone_ref_inv 2',
      '  0 0 0',
      '  1 2 3',
      'boneconstantindices 2',
      '  7',
      '  -1087044529',
    ]));
    expect(exported).toMatch(/boneconstantindices 2\r\n\s+7\r\n\s+-1087044529/);
    const skin = part<OdysseyModelNodeSkin>(second);
    expect(skin).toBeInstanceOf(OdysseyModelNodeSkin);
    expect(skin.bone_quaternions[0].w).toBeCloseTo(1);
    expect(skin.bone_quaternions[1].z).toBeCloseTo(Math.SQRT1_2);
    expect(skin.bone_quaternions[1].w).toBeCloseTo(Math.SQRT1_2);
    const t = skin.bone_translations[1];
    expect([t.x, t.y, t.z]).toEqual([1, 2, 3]);
    // The game reads them signed; on disk they're unsigned words.
    expect(skin.bone_constants).toEqual([7, 3207922767]);
  });

  it('keeps the AABB split flags, and works them out as the game does when absent', () => {
    const tree = (flags: string) => [
      ...TRIANGLE,
      'aabb',
      `  0 0 0 4 1 1 -1${flags}`,
      '  0 0 0 1 1 1 0',
      '  3 0 0 4 1 1 0',
    ];
    const stated = parseOdysseyModelAscii(asciiModel('aabb', tree(' 16')));
    const root = part<OdysseyModelNodeAABB>(stated).rootAABBNode;
    expect(root.mostSignificantPlane).toBe(16);
    expect(exportOdysseyModelAscii(stated)).toMatch(/0\.0 0\.0 0\.0 4\.0 1\.0 1\.0 -1 16/);

    // The second child lies along +x from the first.
    const derived = part<OdysseyModelNodeAABB>(parseOdysseyModelAscii(asciiModel('aabb', tree('')))).rootAABBNode;
    expect(derived.mostSignificantPlane).toBe(1);
    expect(aabbSplitFlags({ ...derived, leftNode: derived.rightNode, rightNode: derived.leftNode })).toBe(8);
  });

  it('reads list rows by line, with a count or up to endlist', () => {
    const model = parseOdysseyModelAscii(asciiModel('trimesh', [
      'verts',
      '  0 0 0',
      '  1 0 0',
      '  0 1 0',
      'endlist',
      'faces 1',
      '  0 1 2  1  0 1 2  0',
      // A third value on each texture row, as the game allows.
      'tverts 3',
      '  0 0 0',
      '  1 0 0',
      '  0 1 0',
      'bitmap after',
    ]));
    const mesh = part(model);
    expect(mesh.verticesCount).toBe(3);
    expect(Array.from(mesh.tvectors[0])).toEqual([0, 0, 1, 0, 0, 1]);
    expect(mesh.textureMap1).toBe('after');
  });

  it('writes a saber\'s counts once, on one line', () => {
    const { exported, second } = roundTrip(asciiModel('lightsaber', [...TRIANGLE, 'inv_count 3 4', 'bitmap blade']));
    expect(exported.match(/inv_count/g)).toHaveLength(1);
    const saber = part<OdysseyModelNodeSaber>(second);
    expect([saber.invCount1, saber.invCount2, saber.textureMap1]).toEqual([3, 4, 'blade']);
    expect(saber.MDXDataBitmap).toBe(0);
  });

  it('prints floats with enough digits to read back the same single-precision value', () => {
    expect(prepareFloat(0.5)).toBe('0.5');
    expect(prepareFloat(1)).toBe('1.0');
    const large = Math.fround(167.86329650878906);
    expect(Math.fround(Number(prepareFloat(large)))).toBe(large);
  });
});
