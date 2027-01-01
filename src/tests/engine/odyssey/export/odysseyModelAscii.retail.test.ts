import { describe, expect, it } from '@jest/globals';
import { OdysseyModelMDXFlag } from '@core/enums/odyssey/OdysseyModelMDXFlag';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { prepareModelForBinary } from '@engine/odyssey/binary/prepareModelForBinary';
import { OdysseyModelNodeAABB } from '@engine/odyssey/OdysseyModelNodeAABB';
import { OdysseyModelNodeAnimMesh } from '@engine/odyssey/OdysseyModelNodeAnimMesh';
import type { OdysseyModelNodeEmitter } from '@engine/odyssey/OdysseyModelNodeEmitter';
import { OdysseyModelNodeLight } from '@engine/odyssey/OdysseyModelNodeLight';
import type { OdysseyModelNodeMesh } from '@engine/odyssey/OdysseyModelNodeMesh';
import type { OdysseyModelNodeReference } from '@engine/odyssey/OdysseyModelNodeReference';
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

/** An emitter's fixed settings. */
const EMITTER = [
  'deadspace 0', 'blastRadius 0', 'blastLength 0', 'numBranches 0', 'controlptsmoothing 0', 'xgrid 4', 'ygrid 4', 'spawntype 0',
  'update Fountain', 'render Normal', 'blend Lighten', 'texture fx_smoke', 'chunkname NULL', 'twosidedtex 0', 'loop 0',
  'renderorder 0', 'm_bFrameBlending 0', 'm_sDepthTextureName NULL',
];

/** A model with an emitter, and one clip holding `keys` for it. */
function emitterModel(keys: string[], position = '1 2 3'): string {
  return [
    'newmodel probe',
    'setsupermodel probe null',
    'classification effect',
    'beginmodelgeom probe',
    'node dummy probe',
    '  parent NULL',
    'endnode',
    'node emitter glow',
    '  parent probe',
    `  position ${position}`,
    ...EMITTER.map((line) => '  ' + line),
    'endnode',
    'endmodelgeom probe',
    'newanim impact probe',
    '  length 1',
    '  node dummy probe',
    '    parent NULL',
    '  endnode',
    '  node dummy glow',
    '    parent probe',
    ...keys.map((line) => '    ' + line),
    '  endnode',
    'doneanim impact probe',
    'donemodel probe',
  ].join(NL);
}

describe('ASCII models keep everything the model holds', () => {
  it('keeps the random frame order switch', () => {
    for (const on of [1, 0]) {
      const { first, exported, second } = roundTrip(asciiModel('emitter', [...EMITTER, 'random 1', `emitterflag13 ${on}`]));
      expect(exported).toMatch(new RegExp(`emitterflag13 ${on}`));
      for (const model of [first, second]) {
        expect(part<{ nFlags: number }>(model).nFlags).toBe(on ? 0x1020 : 0x20);
      }
    }
  });

  it('keeps nodes that share a name, each with its own kind and parent', () => {
    const { exported, second } = roundTrip([
      'newmodel rain',
      'setsupermodel rain null',
      'classification effect',
      'beginmodelgeom rain',
      'node dummy Rain',
      '  parent NULL',
      'endnode',
      'node emitter rain',
      '  parent rain',
      ...EMITTER.map((line) => '  ' + line),
      'endnode',
      'node dummy hand',
      '  parent rain',
      'endnode',
      'node dummy arm',
      '  parent Rain',
      'endnode',
      'node reference hand',
      '  parent arm',
      '  refModel fx_ref',
      '  reattachable 0',
      'endnode',
      'endmodelgeom rain',
      'donemodel rain',
    ].join(NL));
    expect(exported.match(/node \w+ \w+/g)).toEqual(['node dummy Rain', 'node emitter rain', 'node dummy hand', 'node dummy arm', 'node reference hand']);
    const hands: string[] = [];
    const walk = (node: OdysseyModel['rootNode']): void => {
      if (node.name === 'hand') hands.push(node.parent.name);
      node.children.forEach(walk);
    };
    walk(second.rootNode);
    expect(hands).toEqual(['rain', 'arm']);
    expect(second.rootNode.children.map((child) => child.nodeType & OdysseyModelNodeType.Emitter)).toContain(OdysseyModelNodeType.Emitter);
  });

  it('reads NULL as no chunk model, which the games keep as an empty name', () => {
    const chunk = (name: string) => part<{ chunkResRef: string }>(parseOdysseyModelAscii(asciiModel('emitter', [`chunkname ${name}`, 'loop 1']))).chunkResRef;
    expect([chunk('NULL'), chunk('null'), chunk('plc_chunkybit01')]).toEqual(['', '', 'plc_chunkybit01']);
  });

  it('writes a curved key as its value and two handles', () => {
    const { exported, second } = roundTrip(emitterModel([
      'positionbezierkey',
      '  0 2 2 3  0.1 0.2 0.3  0.4 0.5 0.6',
      'endlist',
      'colorStartbezierkey',
      '  0 1 0.5 0.25  0 0.1 0.2  0.3 0.4 0.5',
      'endlist',
    ]));
    expect(exported).toMatch(/positionbezierkey\r\n\s+0\.0 2\.0 2\.0 3\.0 0\.1 0\.2 0\.3 0\.4 0\.5 0\.6\r\n/);
    expect(exported).toMatch(/colorstartbezierkey\r\n\s+0\.0 1\.0 0\.5 0\.25 0\.0 0\.1 0\.2 0\.3 0\.4 0\.5\r\n/i);
    const keys = [...second.animations[0].nodes[1].controllers.values()].map((c) => c.data[0]);
    expect(keys[0]).toMatchObject({ isBezier: true, a: { x: 1, y: 0, z: 0 }, b: { x: 0.1, y: 0.2, z: 0.3 }, c: { x: 0.4, y: 0.5, z: 0.6 } });
    expect(keys[1]).toMatchObject({ isBezier: true, a: { x: 1, y: 0.5, z: 0.25 }, b: { x: 0, y: 0.1, z: 0.2 }, c: { x: 0.3, y: 0.4, z: 0.5 } });
  });

  it('still reads curved positions from older exports, which repeat the point', () => {
    const model = parseOdysseyModelAscii(emitterModel(['positionbezierkey', '  0 2 2 3  1 0 0  0.1 0.2 0.3  0.4 0.5 0.6', 'endlist']));
    const [key] = [...model.animations[0].nodes[1].controllers.values()].map((c) => c.data[0]);
    expect(key).toMatchObject({ a: { x: 1, y: 0, z: 0 }, b: { x: 0.1, y: 0.2, z: 0.3 }, c: { x: 0.4, y: 0.5, z: 0.6 } });
  });
});

describe('names left empty', () => {
  const SIZES = ['deadspace 0', 'blastRadius 0', 'blastLength 0', 'numBranches 0', 'controlptsmoothing 0', 'xgrid 1', 'ygrid 1', 'spawntype 0', 'm_bFrameBlending 0'];
  const EMITTER = [...SIZES, 'update Fountain', 'render Normal', 'blend Lighten', 'texture fx_spark', 'chunkname', 'twosidedtex 1', 'loop 0', 'renderorder 3'];

  it('keeps an emitter with no chunk model without one', () => {
    const { first, exported, second } = roundTrip(asciiModel('emitter', EMITTER));
    expect(exported).toMatch(/chunkname *\r\n/);
    for (const model of [first, second]) {
      const em = part<OdysseyModelNodeEmitter>(model);
      expect([em.textureResRef, em.chunkResRef, em.twoSidedTex, em.loop, em.renderOrder]).toEqual(['fx_spark', '', 1, 0, 3]);
    }
  });

  it('still reads a chunk model that is named', () => {
    const { second } = roundTrip(asciiModel('emitter', EMITTER.map((line) => (line === 'chunkname' ? 'chunkname FX_Rock' : line))));
    expect(part<OdysseyModelNodeEmitter>(second).chunkResRef).toBe('fx_rock');
  });

  it('keeps the rest of an emitter whose texture and modes are empty', () => {
    const { second } = roundTrip(asciiModel('emitter', [...SIZES, 'update', 'render', 'blend', 'texture', 'chunkname', 'twosidedtex 1', 'loop 1', 'renderorder 3']));
    const em = part<OdysseyModelNodeEmitter>(second);
    expect([em.updateMode, em.renderMode, em.blendMode, em.textureResRef, em.chunkResRef]).toEqual(['', '', '', '', '']);
    expect([em.twoSidedTex, em.loop, em.renderOrder]).toEqual([1, 1, 3]);
  });

  it('keeps the settings after an empty texture or reference', () => {
    const mesh = part(parseOdysseyModelAscii(asciiModel('trimesh', ['bitmap', 'texture1 wall_lm', ...TRIANGLE])));
    expect([mesh.textureMap1, mesh.textureMap2, mesh.faceCount]).toEqual(['', 'wall_lm', 1]);
    const ref = part<OdysseyModelNodeReference>(parseOdysseyModelAscii(asciiModel('reference', ['refmodel', 'reattachable 1'])));
    expect([ref.modelName, ref.reattachable]).toEqual(['', 1]);
  });

  it('keeps whose child each animated part is', () => {
    const lines = asciiModel('dummy', ['position 0 0 1']).split(NL);
    lines.splice(-2, 0, 'node dummy tip', '  parent part', 'endnode');
    lines.splice(-1, 0, 'newanim spin probe', '  length 1', '  animroot probe',
      'node dummy probe', '  parent NULL', 'endnode', 'node dummy part', '  parent probe', 'endnode', 'node dummy tip', '  parent part', 'endnode', 'doneanim spin probe');
    const { mdl, mdx } = OdysseyModelBinaryWriter.write(parseOdysseyModelAscii(lines.join(NL)));
    const again = parseOdysseyModelAscii(exportOdysseyModelAscii(OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false })));
    const root = again.animations[0].rootNode;
    expect(root.children.map(({ name }) => name)).toEqual(['part']);
    expect(root.children[0].children.map(({ name }) => name)).toEqual(['tip']);
  });
});
