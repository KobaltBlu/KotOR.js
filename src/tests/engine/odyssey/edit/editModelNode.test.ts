/**
 * @jest-environment node
 *
 * Moving and turning a node where it rests: the node and its one-row rest
 * keys agree, and a written model keeps the edit.
 */
import { describe, expect, it } from '@jest/globals';
import { OdysseyModelControllerType } from '@core/enums/odyssey/OdysseyModelControllerType';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { modelFileStem, renameNode, restKeys, setEmitterFlag, setNodeRestOrientation, setNodeRestPosition, setRestKey } from '@engine/odyssey/edit/editModelNode';
import { OdysseyController } from '@engine/odyssey/controllers/OdysseyController';
import { OdysseyModelEmitterFlag } from '@core/enums/odyssey/OdysseyModelEmitterFlag';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';
import type { OdysseyModelNodeEmitter } from '@engine/odyssey/OdysseyModelNodeEmitter';
import { buildTestModelBuffers } from '@/tests/helpers/testOdysseyModel';
import { exportOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAscii';
import { parseOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAsciiParser';

const files = buildTestModelBuffers({ name: 'm01aa_01a', meshName: 'floor', texture: 'lmy_floor' });

describe('editModelNode', () => {
  it('moves and turns a node at rest, and the written model keeps it', () => {
    const model = OdysseyModel.FromBuffers(files.mdl, files.mdx);
    const node = model.rootNode.children[0];
    setNodeRestPosition(node, { x: 1, y: 2, z: 3 });
    const half = Math.SQRT1_2;
    setNodeRestOrientation(node, { x: 0, y: 0, z: half, w: half });

    const position = node.controllers.get(OdysseyModelControllerType.Position)?.data[0];
    if(position) expect([position.x, position.y, position.z]).toEqual([1, 2, 3]);

    const written = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
    const again = OdysseyModel.FromBuffers(written.mdl, written.mdx, { preserveSourceBinary: false }).rootNode.children[0];
    expect([again.position.x, again.position.y, again.position.z]).toEqual([1, 2, 3]);
    expect(again.quaternion.z).toBeCloseTo(half, 4);
    expect(again.quaternion.w).toBeCloseTo(half, 4);
    const key = again.controllers.get(OdysseyModelControllerType.Position)?.data[0];
    expect(key && [key.x, key.y, key.z]).toEqual([1, 2, 3]);
  });

  it('tells listeners about edits to a model read from ASCII', () => {
    const ascii = parseOdysseyModelAscii(exportOdysseyModelAscii(OdysseyModel.FromBuffers(files.mdl, files.mdx)));
    const kinds: string[] = [];
    ascii.addChangeListener((event) => kinds.push(event.kind));
    ascii.markNodeTransformChanged(ascii.rootNode.uuid);
    expect(kinds).toEqual(['node.transform']);
  });

  it('keeps a node moved in a model read from ASCII when written as ASCII again', () => {
    const ascii = parseOdysseyModelAscii(exportOdysseyModelAscii(OdysseyModel.FromBuffers(files.mdl, files.mdx)));
    const name = ascii.rootNode.children[0].name.toLowerCase();
    setNodeRestPosition(ascii.nodes.get(name)!, { x: 4, y: 5, z: 6 });
    const half = Math.SQRT1_2;
    setNodeRestOrientation(ascii.nodes.get(name)!, { x: 0, y: 0, z: half, w: half });
    const again = parseOdysseyModelAscii(exportOdysseyModelAscii(ascii)).nodes.get(name)!;
    expect([again.position.x, again.position.y, again.position.z]).toEqual([4, 5, 6]);
    expect(Math.abs(again.quaternion.z)).toBeCloseTo(half, 4);
    expect(Math.abs(again.quaternion.w)).toBeCloseTo(half, 4);
  });

  it('renames a node, its entry in the name list and the written model', () => {
    const model = OdysseyModel.FromBuffers(files.mdl, files.mdx);
    const node = model.rootNode.children[0];
    expect(() => renameNode(model, node, model.rootNode.name)).toThrow();
    expect(() => renameNode(model, node, 'two words')).toThrow();
    renameNode(model, node, 'Floor_New');
    expect(node.name).toBe('floor_new');
    expect(model.nodes.get('floor_new')).toBe(node);
    expect(model.nodes.has('floor')).toBe(false);
    const written = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
    const again = OdysseyModel.FromBuffers(written.mdl, written.mdx, { preserveSourceBinary: false });
    expect(again.rootNode.children[0].name).toBe('floor_new');
  });

  it('reads and sets a node\'s one-row keys, colours as three values', () => {
    const model = OdysseyModel.FromBuffers(files.mdl, files.mdx);
    const node = model.rootNode.children[0];
    node.nodeType |= OdysseyModelNodeType.Light;
    const controller = (type: OdysseyModelControllerType, columnCount: number, frame: object) => new OdysseyController({
      type, nodeType: node.nodeType, frameCount: 1, timeKeyIndex: 0, dataValueIndex: 0, columnCount, supermodelLink: -1, data: [{ time: 0, ...frame } as any],
    });
    node.controllers.set(OdysseyModelControllerType.Color, controller(OdysseyModelControllerType.Color, 3, { x: 1, y: 0.5, z: 0 }));
    node.controllers.set(OdysseyModelControllerType.Radius, controller(OdysseyModelControllerType.Radius, 1, { value: 4 }));
    const keys = restKeys(node);
    expect(keys.find((k) => k.label === 'color')?.values).toEqual([1, 0.5, 0]);
    expect(keys.find((k) => k.label === 'radius')?.values).toEqual([4]);
    expect(keys.some((k) => k.type === OdysseyModelControllerType.Position)).toBe(false);
    setRestKey(node, OdysseyModelControllerType.Color, [0, 0, 1]);
    setRestKey(node, OdysseyModelControllerType.Radius, [7]);
    expect(restKeys(node).find((k) => k.label === 'color')?.values).toEqual([0, 0, 1]);
    expect(restKeys(node).find((k) => k.label === 'radius')?.values).toEqual([7]);
  });

  it('sets an emitter flag in its flag word and the flags read from it', () => {
    const emitter = { nFlags: OdysseyModelEmitterFlag.TINTED, flags: { isTinted: true, isP2P: false } } as unknown as OdysseyModelNodeEmitter;
    setEmitterFlag(emitter, OdysseyModelEmitterFlag.P2P, true);
    setEmitterFlag(emitter, OdysseyModelEmitterFlag.TINTED, false);
    expect(emitter.nFlags).toBe(OdysseyModelEmitterFlag.P2P);
    expect(emitter.flags.isP2P).toBe(true);
    expect(emitter.flags.isTinted).toBe(false);
  });

  it('names a model file without its extension', () => {
    expect(modelFileStem('C:/models/c_bantha.mdl')).toBe('c_bantha');
    expect(modelFileStem('c_bantha.mdl.ascii')).toBe('c_bantha');
    expect(modelFileStem('dir\\p_bastilabb.MDX')).toBe('p_bastilabb');
  });
});
