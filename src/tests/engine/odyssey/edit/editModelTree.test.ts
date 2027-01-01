/**
 * @jest-environment node
 *
 * Adding, removing, copying and moving nodes: the written model keeps the
 * change, names stay where they were, and skins keep their bones.
 */
import { describe, expect, it } from '@jest/globals';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import type { OdysseyModelNode } from '@engine/odyssey/OdysseyModelNode';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import {
  addNode, copyNodeTree, deleteNode, duplicateNode, nodesDepthFirst, pasteNodeTree, reparentNode,
} from '@engine/odyssey/edit/editModelTree';
import { addTrack, newAnimation } from '@engine/odyssey/edit/editModelAnimation';
import { matchClipBones } from '@engine/odyssey/matchClipBones';
import { OdysseyModelControllerType } from '@core/enums/odyssey/OdysseyModelControllerType';
import { buildTestModelBuffers } from '@/tests/helpers/testOdysseyModel';
import { Quaternion, Vector3 } from '@math';

const files = buildTestModelBuffers({ name: 'm01aa_01a', meshName: 'floor', texture: 'lmy_floor' });
const open = () => OdysseyModel.FromBuffers(files.mdl, files.mdx);
const reread = (model: OdysseyModel) => {
  const written = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
  return OdysseyModel.FromBuffers(written.mdl, written.mdx, { preserveSourceBinary: false });
};
const names = (model: OdysseyModel) => nodesDepthFirst(model).map((n) => n.name);

describe('editModelTree', () => {
  it('adds a node of each kind under a free name and the written model keeps them', () => {
    const model = open();
    const light = addNode(model, model.rootNode, 'light', 'floor');
    expect(light.name).toBe('floor1');
    const emitter = addNode(model, light, 'emitter');
    addNode(model, model.rootNode, 'dummy', 'hook');
    addNode(model, model.rootNode, 'reference', 'ref');
    expect(light.nameIndex).toBe(model.names.indexOf('floor1'));
    expect(light.nodeNumber).toBe(light.nameIndex);
    expect(model.geometryHeader.nodeCount).toBe(6);

    const again = reread(model);
    expect(names(again)).toEqual(['m01aa_01a', 'floor', 'floor1', 'emitter', 'hook', 'ref']);
    expect(again.nodes.get('floor1')!.nodeType & OdysseyModelNodeType.Light).toBeTruthy();
    expect(again.nodes.get('emitter')!.nodeType & OdysseyModelNodeType.Emitter).toBeTruthy();
    expect(again.nodes.get('emitter')!.parent.name).toBe('floor1');
    expect(again.nodes.get('ref')!.nodeType & OdysseyModelNodeType.Reference).toBeTruthy();
    expect(emitter.uuid).not.toBe(light.uuid);
  });

  it('duplicates a mesh beside itself with its geometry', () => {
    const model = open();
    const floor = model.nodes.get('floor')!;
    const copy = duplicateNode(model, floor) as OdysseyModelNode & { vertices?: ArrayLike<number> };
    expect(copy.name).toBe('floor1');
    expect(copy.parent).toBe(model.rootNode);
    expect(Array.from(copy.vertices ?? [])).toEqual(Array.from((floor as any).vertices));
    const again = reread(model);
    expect(names(again)).toEqual(['m01aa_01a', 'floor', 'floor1']);
    expect((again.nodes.get('floor1') as any).textureMap1).toBe('lmy_floor');
  });

  it('deletes a node, leaving the other names where they were', () => {
    const model = open();
    addNode(model, model.rootNode, 'dummy', 'hook');
    const hookIndex = model.nodes.get('hook')!.nameIndex;
    deleteNode(model, model.nodes.get('floor')!);
    expect(model.nodes.has('floor')).toBe(false);
    expect(model.nodes.get('hook')!.nameIndex).toBe(hookIndex);
    expect(() => deleteNode(model, model.rootNode)).toThrow();
    expect(names(reread(model))).toEqual(['m01aa_01a', 'hook']);
  });

  it('moves a node under another, keeping where it sits in the model', () => {
    const model = open();
    const hook = addNode(model, model.rootNode, 'dummy', 'hook');
    hook.position.set(1, 0, 0);
    const floor = model.nodes.get('floor')!;
    const worldBefore = floor.position.clone().add(new Vector3());
    reparentNode(model, floor, hook);
    expect(floor.parent).toBe(hook);
    expect(floor.position.x).toBeCloseTo(worldBefore.x - 1, 5);
    expect(floor.position.y).toBeCloseTo(worldBefore.y, 5);
    expect(() => reparentNode(model, hook, floor)).toThrow();
    const again = reread(model);
    expect(again.nodes.get('floor')!.parent.name).toBe('hook');
    expect(again.nodes.get('floor')!.position.x).toBeCloseTo(worldBefore.x - 1, 4);
  });

  it('puts a node in another order among those beside it', () => {
    const model = open();
    const [a, b, c] = ['a', 'b', 'c'].map((name) => addNode(model, model.rootNode, 'dummy', name));
    const order = () => model.rootNode.children.filter((child) => [a, b, c].includes(child)).map(({ name }) => name).join('');
    reparentNode(model, a, model.rootNode);
    expect(order()).toBe('bca');
    reparentNode(model, a, model.rootNode, model.rootNode.children.indexOf(c));
    expect(order()).toBe('bac');
    reparentNode(model, b, model.rootNode, model.rootNode.children.indexOf(c));
    expect(order()).toBe('abc');
  });

  it('moves a node in the clips along with the model, or they would leave it still', () => {
    const model = open();
    const clip = newAnimation(model, 'open');
    addTrack(model, clip, 'floor', OdysseyModelControllerType.Position);
    const hook = addNode(model, model.rootNode, 'dummy', 'hook');
    reparentNode(model, model.nodes.get('floor')!, hook);
    const again = reread(model);
    const moved: string[] = [];
    matchClipBones(again, again.animations[0], (bone, node) => { if(bone.controllers.size) moved.push(node.name); });
    expect(moved).toEqual(['floor']);
  });

  it('moves both of a node\'s tracks in a clip, and not those of another node of its name', () => {
    const model = open();
    const clip = newAnimation(model, 'open');
    addTrack(model, clip, 'floor', OdysseyModelControllerType.Position);
    const [first] = clip.nodes.filter(({ name }) => name === 'floor');
    const floor = model.nodes.get('floor')!;
    first.nodeNumber = floor.nodeNumber;
    const like = (nodeNumber: number) => {
      const copy = Object.assign(Object.create(Object.getPrototypeOf(first)) as typeof first, first, { nodeNumber, children: [], parent: clip.rootNode });
      clip.nodes.push(copy);
      clip.rootNode.children.push(copy);
      return copy;
    };
    const [second, other] = [like(floor.nodeNumber), like(99)];
    const hook = addNode(model, model.rootNode, 'dummy', 'hook');
    reparentNode(model, floor, hook);
    expect([first, second, other].map(({ parent }) => parent.name)).toEqual(['hook', 'hook', clip.rootNode.name]);
  });

  it('pastes a copied node into another model', () => {
    const from = open();
    const to = OdysseyModel.FromBuffers(...Object.values(buildTestModelBuffers({ name: 'other' })) as [Uint8Array, Uint8Array]);
    const clipboard = copyNodeTree(from, from.nodes.get('floor')!);
    const pasted = pasteNodeTree(to, to.rootNode, clipboard, 'floor');
    expect(pasted.odysseyModel).toBe(to);
    expect(names(reread(to))).toEqual(['other', 'floor']);
  });

  it('keeps a skin on its bones when the nodes before them move', () => {
    const model = open();
    const a = addNode(model, model.rootNode, 'dummy', 'bone_a');
    const b = addNode(model, model.rootNode, 'dummy', 'bone_b');
    const skin = {
      name: 'skin', nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Skin,
      children: [], parent: model.rootNode,
    } as unknown as OdysseyModelNode;
    model.rootNode.children.push(skin);
    // Bones counted against the walk the skin is part of.
    const walk = nodesDepthFirst(model);
    (skin as any).bone_parts = [walk.indexOf(b), walk.indexOf(a), ...new Array(15).fill(0)];
    (skin as any).bone_mapping = walk.map((n) => (n === b ? 0 : n === a ? 1 : -1));
    (skin as any).bone_translations = walk.map((_, i) => new Vector3(i, 0, 0));
    (skin as any).bone_quaternions = walk.map(() => new Quaternion(0, 0, 0, 1));
    (skin as any).bone_constants = walk.map(() => 0);
    const aTranslation = (skin as any).bone_translations[walk.indexOf(a)].x;

    // Two nodes go in ahead of the bones.
    addNode(model, model.nodes.get('floor')!, 'dummy', 'extra');
    addNode(model, model.nodes.get('floor')!, 'light', 'lamp');
    const after = nodesDepthFirst(model);
    const s = skin as any;
    expect(after[s.bone_parts[0]]).toBe(b);
    expect(after[s.bone_parts[1]]).toBe(a);
    expect(s.bone_mapping[after.indexOf(b)]).toBe(0);
    expect(s.bone_mapping.length).toBe(after.length);
    expect(s.bone_translations[after.indexOf(a)].x).toBe(aTranslation);

    expect(() => deleteNode(model, a)).toThrow(/bone/);
    expect(model.nodes.has('bone_a')).toBe(true);
    expect(after[s.bone_parts[1]]).toBe(a);
  });
});
