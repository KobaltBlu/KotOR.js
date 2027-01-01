/**
 * @jest-environment node
 *
 * Making, copying and changing a model's own animations: the written model
 * keeps each change and its nodes point at the model's.
 */
import { describe, expect, it } from '@jest/globals';
import { OdysseyModelControllerType } from '@core/enums/odyssey/OdysseyModelControllerType';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import {
  addTrack, copyAnimation, deleteAnimation, deleteAnimationEvent, deleteTrack, freeAnimationName, keyValueCount,
  newAnimation, renameAnimation, setAnimationEvent, setAnimationTiming, trackTypesFor,
} from '@engine/odyssey/edit/editModelAnimation';
import { unpackQuaternion } from '@engine/odyssey/binary/packedQuaternion';
import { buildTestModelBuffers } from '@/tests/helpers/testOdysseyModel';

const files = buildTestModelBuffers({ name: 'm01aa_01a', meshName: 'floor', texture: 'lmy_floor' });
const open = () => OdysseyModel.FromBuffers(files.mdl, files.mdx);
const reread = (model: OdysseyModel) => {
  const written = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
  return OdysseyModel.FromBuffers(written.mdl, written.mdx, { preserveSourceBinary: false });
};

describe('editModelAnimation', () => {
  it('makes an animation with a node per model node and the written model keeps it', () => {
    const model = open();
    const anim = newAnimation(model, 'Walk', 2, 0.5);
    expect(anim.name).toBe('walk');
    expect(anim.nodes.map((n) => n.name)).toEqual(['m01aa_01a', 'floor']);
    const floor = model.nodes.get('floor')!;
    expect(anim.nodes[1].nameIndex).toBe(floor.nameIndex);
    expect(anim.nodes[1].nodeNumber).toBe(floor.nodeNumber);
    expect(() => newAnimation(model, 'walk')).toThrow();
    expect(freeAnimationName(model, 'walk')).toBe('walk1');

    addTrack(model, anim, 'floor', OdysseyModelControllerType.Position, 1);
    anim.nodes[1].controllers.get(OdysseyModelControllerType.Position)!.data[0].x = 0.5;
    setAnimationEvent(anim, undefined, { time: 1.5, name: 'snd_footstep' });
    setAnimationEvent(anim, undefined, { time: 0.25, name: 'hit' });
    expect(anim.events.map((e) => e.name)).toEqual(['hit', 'snd_footstep']);

    const again = reread(model).animations.find((a) => a.name === 'walk')!;
    expect(again.length).toBeCloseTo(2);
    expect(again.transition).toBeCloseTo(0.5);
    expect(again.events.map((e) => [e.name, Number(e.length.toFixed(3))])).toEqual([['hit', 0.25], ['snd_footstep', 1.5]]);
    const key = again.nodes.find((n) => n.name === 'floor')!.controllers.get(OdysseyModelControllerType.Position)!.data[0];
    expect([key.time, key.x]).toEqual([1, 0.5]);
  });

  it('copies, renames and deletes animations', () => {
    const model = open();
    newAnimation(model, 'walk', 1);
    addTrack(model, model.animations[0], 'floor', OdysseyModelControllerType.Orientation);
    const copy = copyAnimation(model, model, 'walk', 'run');
    expect(copy.nodes.find((n) => n.name === 'floor')!.controllers.has(OdysseyModelControllerType.Orientation)).toBe(true);
    expect(copy.nodes[0]).not.toBe(model.animations[0].nodes[0]);
    renameAnimation(model, copy, 'sprint');
    expect(() => renameAnimation(model, copy, 'walk')).toThrow();
    deleteAnimation(model, model.animations[0]);
    expect(reread(model).animations.map((a) => a.name)).toEqual(['sprint']);
  });

  it('copies an animation from another model, adding names its nodes need', () => {
    const model = open();
    const other = OdysseyModel.FromBuffers(...Object.values(buildTestModelBuffers({ name: 's_super', meshName: 'tail' })) as [Uint8Array, Uint8Array]);
    newAnimation(other, 'swish', 1);
    addTrack(other, other.animations[0], 'tail', OdysseyModelControllerType.Position);
    const copy = copyAnimation(model, other, 'swish');
    const tail = copy.nodes.find((n) => n.name === 'tail')!;
    expect(model.names[tail.nameIndex]).toBe('tail');
    expect(reread(model).animations[0].nodes.map((n) => n.name)).toContain('tail');
  });

  it('shortens an animation, dropping keys and events past the end', () => {
    const model = open();
    const anim = newAnimation(model, 'walk', 2);
    addTrack(model, anim, 'floor', OdysseyModelControllerType.Position, 1.8);
    setAnimationEvent(anim, undefined, { time: 1.9, name: 'hit' });
    setAnimationTiming(anim, { length: 1 });
    expect(anim.nodes[1].controllers.get(OdysseyModelControllerType.Position)!.data).toHaveLength(0);
    expect(anim.events).toHaveLength(0);
    setAnimationEvent(anim, undefined, { time: 0.5, name: 'hit' });
    deleteAnimationEvent(anim, 0);
    expect(anim.events).toHaveLength(0);
    deleteTrack(anim, 'floor', OdysseyModelControllerType.Position);
    expect(anim.nodes[1].controllers.size).toBe(0);
  });

  it('offers the tracks a node type can hold', () => {
    const light = trackTypesFor(OdysseyModelNodeType.Header | OdysseyModelNodeType.Light).map((t) => t.label);
    expect(light).toEqual(expect.arrayContaining(['position', 'orientation', 'color', 'radius', 'multiplier']));
    const mesh = trackTypesFor(OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh).map((t) => t.label);
    expect(mesh).toEqual(expect.arrayContaining(['alpha', 'selfillumcolor']));
    expect(mesh).not.toContain('radius');
    expect(keyValueCount(OdysseyModelControllerType.Color, OdysseyModelNodeType.Light)).toBe(3);
    expect(keyValueCount(OdysseyModelControllerType.Orientation, OdysseyModelNodeType.Header)).toBe(4);
  });

  it('gives drag one value, though a glow colour has the same number', () => {
    const header = OdysseyModelNodeType.Header;
    expect(keyValueCount(OdysseyModelControllerType.Drag, header | OdysseyModelNodeType.Emitter)).toBe(1);
    expect(keyValueCount(OdysseyModelControllerType.VerticalDisplacement, header | OdysseyModelNodeType.Light)).toBe(1);
    expect(keyValueCount(OdysseyModelControllerType.SelfIllumColor, header | OdysseyModelNodeType.Mesh)).toBe(3);
  });

  it('leaves the other keys of a packed track as they were when one is changed', () => {
    const made = open(), anim = newAnimation(made, 'walk', 2);
    addTrack(made, anim, 'floor', OdysseyModelControllerType.Orientation, 0);
    const keys = anim.nodes[1].controllers.get(OdysseyModelControllerType.Orientation)!.data;
    keys.push({ ...keys[0], time: 1 });
    const plain = reread(made), node = plain.animations[0].nodes[1], turns = node.controllers.get(OdysseyModelControllerType.Orientation)!;
    // Two words that unpack to turns the packer would write another way, past the edge of what a turn can be.
    const words = [0xffffffff, 0x00000000], source = node.controllerSource!, key = source.keys.find((each) => each.type === OdysseyModelControllerType.Orientation)!;
    source.data = Uint32Array.from([...key.times, ...words]);
    Object.assign(key, { columnCount: 2, values: Uint32Array.from(words), timeKeyIndex: 0, dataValueIndex: 2 });
    source.keys = [key];
    words.forEach((word, i) => { const [x, y, z, w] = unpackQuaternion(word); Object.assign(turns.data[i], { x, y, z, w }); });
    const packed = reread(plain), track = (model: OdysseyModel) => model.animations[0].nodes[1].controllerSource!.keys[0];
    expect([...track(packed).values]).toEqual(words);

    Object.assign(packed.animations[0].nodes[1].controllers.get(OdysseyModelControllerType.Orientation)!.data[1], { x: 0, y: 0, z: 0, w: 1 });
    const again = track(reread(packed));
    expect([again.columnCount, again.values[0]]).toEqual([2, words[0]]);
    expect(again.values[1]).not.toBe(words[1]);
  });

  it('keeps every key of a curved track when one is added in front', () => {
    const model = open(), anim = newAnimation(model, 'walk', 2);
    addTrack(model, anim, 'floor', OdysseyModelControllerType.Position, 1);
    const track = anim.nodes[1].controllers.get(OdysseyModelControllerType.Position) as any;
    Object.assign(track.data[0], { x: 3, y: 4, z: 5, isBezier: true, a: { x: 3, y: 4, z: 5 }, b: { x: 1, y: 0, z: 0 }, c: { x: 0, y: 1, z: 0 } });
    const read = reread(model), curved = read.animations[0].nodes[1].controllers.get(OdysseyModelControllerType.Position) as any;
    expect(read.animations[0].nodes[1].controllerSource!.keys[0].columnCount).toBe(0x13);
    curved.data.unshift({ time: 0, x: 7, y: 8, z: 9, value: 0 });
    const after = reread(read).animations[0].nodes[1].controllers.get(OdysseyModelControllerType.Position) as any;
    expect(after.data.map((key: any) => [key.time, key.x, key.y, key.z])).toEqual([[0, 7, 8, 9], [1, 3, 4, 5]]);
  });

  it("drops keys past the end that the bone's kind has no use for", () => {
    const model = open(), anim = newAnimation(model, 'open', 4);
    addTrack(model, anim, 'floor', OdysseyModelControllerType.Position, 0);
    const keys = anim.nodes[1].controllers.get(OdysseyModelControllerType.Position)!.data;
    keys.push({ ...keys[0], time: 3 });
    const read = reread(model), node = read.animations[0].nodes[1], key = node.controllerSource!.keys[0];
    key.controller = undefined;
    node.controllers.clear();
    setAnimationTiming(read.animations[0], { length: 2 });
    expect([key.frameCount, key.times.length, key.values.length, node.controllerSource!.data.length]).toEqual([1, 1, 3, 4]);
  });
});
