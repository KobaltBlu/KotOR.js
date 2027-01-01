/**
 * @jest-environment node
 *
 * Making an effect from nothing: what is put in is what its written file holds.
 */
import { describe, expect, it } from '@jest/globals';
import { OdysseyModelClass } from '@core/enums/odyssey/OdysseyModelClass';
import { OdysseyModelControllerType as Key } from '@core/enums/odyssey/OdysseyModelControllerType';
import { OdysseyModelEngine } from '@core/enums/odyssey/OdysseyModelEngine';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { newEffectModel, putRestKey, setModelEngine, setTrackKeys } from '@engine/odyssey/edit/editEffectModel';
import { newAnimation } from '@engine/odyssey/edit/editModelAnimation';
import { setNodeRestPosition } from '@engine/odyssey/edit/editModelNode';
import { addGlowingMesh, addNode } from '@engine/odyssey/edit/editModelTree';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import type { OdysseyModelNodeMesh } from '@engine/odyssey/OdysseyModelNodeMesh';

const written = (model: OdysseyModel, game: OdysseyModelEngine) => {
  const { mdl, mdx } = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game });
  return OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
};

describe('an effect read from a file of one game', () => {
  it('is written for the other as if it was made for that', () => {
    const make = (game: OdysseyModelEngine) => {
      const model = newEffectModel('v_spark', game);
      newAnimation(model, 'impact', 1);
      addNode(model, model.rootNode, 'emitter', 'sparks');
      addGlowingMesh(model, model.rootNode, 'ring', { texture: 'fx_ring', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], uvs: [[0, 0], [1, 0], [0, 1]], faces: [[0, 1, 2]] });
      return model;
    };
    const bytes = (model: OdysseyModel, game: OdysseyModelEngine) => OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game });
    const read = written(make(OdysseyModelEngine.K1), OdysseyModelEngine.K1);
    setModelEngine(read, OdysseyModelEngine.K2);
    const moved = bytes(read, OdysseyModelEngine.K2);
    const meant = bytes(written(make(OdysseyModelEngine.K2), OdysseyModelEngine.K2), OdysseyModelEngine.K2);
    expect(Buffer.from(moved.mdl).equals(Buffer.from(meant.mdl))).toBe(true);
    expect(Buffer.from(moved.mdx).equals(Buffer.from(meant.mdx))).toBe(true);
  });
});

describe.each([['K1', OdysseyModelEngine.K1], ['TSL', OdysseyModelEngine.K2]])('a new effect for %s', (_name, game) => {
  it('is an empty effect that no fog covers', () => {
    const model = written(newEffectModel('V_Spark', game), game);
    expect(model.rootNode.name).toBe('v_spark');
    expect(model.rootNode.children).toHaveLength(0);
    expect(model.modelHeader.classification).toBe(OdysseyModelClass.EFFECT);
    expect(() => newEffectModel('two words', game)).toThrow('model name');
  });

  it('keeps what a part has at rest, also what a new one lacks', () => {
    const model = newEffectModel('v_spark', game);
    const sparks = addNode(model, model.rootNode, 'emitter', 'sparks');
    putRestKey(sparks, Key.Drag, [0.5]);
    putRestKey(sparks, Key.ColorMid, [1, 0.5, 0.25]);
    const { controllers } = written(model, game).nodes.get('sparks')!;
    expect(controllers.get(Key.Drag)!.data[0].value).toBe(0.5);
    expect(controllers.get(Key.ColorMid)!.data[0]).toMatchObject({ x: 1, y: 0.5, z: 0.25 });
    expect(() => putRestKey(sparks, Key.Drag, [1, 2, 3])).toThrow('one number');
  });

  it('writes a path from its places, marked as the games mark theirs', () => {
    const model = newEffectModel('v_spark', game);
    const path = addNode(model, model.rootNode, 'dummy', 'path');
    setNodeRestPosition(path, { x: 1, y: 0, z: 0 });
    const impact = newAnimation(model, 'impact', 2, 0);
    setTrackKeys(model, impact, 'path', Key.Position, [[2, 1, 0, 3], [0, 1, 0, 0]]);
    expect(() => setTrackKeys(model, impact, 'path', Key.Scale, [[3, 1]])).toThrow('outside');

    const track = written(model, game).animations[0].nodes.find(({ name }) => name === 'path')!.controllers.get(Key.Position)!;
    expect(track.data.map(({ time, x, y, z }) => [time, x, y, z])).toEqual([[0, 0, 0, 0], [2, 0, 0, 3]]);
    expect(track.supermodelLink).toBe(16);

    setTrackKeys(model, impact, 'path', Key.Position, []);
    expect(impact.nodes.find(({ name }) => name === 'path')!.controllers.size).toBe(0);
  });

  it('adds a flat picture', () => {
    const model = newEffectModel('v_spark', game);
    const flat = {
      texture: 'fx_ring', vertices: [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]], uvs: [[0, 0], [1, 0], [1, 1], [0, 1]], faces: [[0, 1, 2], [0, 2, 3]],
    } as const;
    addGlowingMesh(model, model.rootNode, 'ring', flat);
    const ring = written(model, game).nodes.get('ring') as OdysseyModelNodeMesh;
    expect([ring.textureMap1, ring.verticesCount, ring.faceArrayDefinition.count]).toEqual(['fx_ring', 4, 2]);
    expect(() => addGlowingMesh(model, model.rootNode, 'bad', { ...flat, faces: [[0, 1, 9]] })).toThrow('corner');
  });
});
