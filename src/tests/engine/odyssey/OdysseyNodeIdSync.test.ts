/**
 * node-id mapping: model node.id (nodeNumber) is shared across the
 * supermodel chain; nameIndex is per-model. Anim resolve prefers nodesById.
 */
import { describe, expect, test } from '@jest/globals';
import {
  createAnimationSyncReference,
  synchronizeAnimationToModel,
  synchronizeNodeIds,
  getMaxNodeIdFromMap,
} from '@engine/odyssey/OdysseyNodeIdSync';
import { Node as OdysseyObject3D } from '@gpu/scene/Node';

function makeObj(
  name: string,
  nodeNumber: number,
  nameIndex: number,
): OdysseyObject3D {
  const obj = new OdysseyObject3D();
  obj.name = name;
  (obj as any).odysseyModelNode = { name, nodeNumber, nameIndex };
  return obj;
}

function makeAnimNode(
  name: string,
  nodeNumber: number,
  nameIndex: number,
): any {
  return {
    name,
    nodeNumber,
    nameIndex,
    children: [] as any[],
  };
}

describe('OdysseyNodeIdSync / nodesById', () => {
  test('synchronizeNodeIds copies reference ids by name and assigns new ids to unmatched', () => {
    const nextId = { value: 100 };
    const reference = {
      name: 'root',
      nodeNumber: 0,
      children: [
        { name: 'pelvis_g', nodeNumber: 68, children: [
          { name: 'lfoot_g', nodeNumber: 71, children: [] as any[] },
        ]},
      ],
    };
    const target = {
      name: 's_female03',
      nodeNumber: 0,
      children: [
        { name: 'pelvis_g', nodeNumber: 5, children: [
          { name: 'lfoot_g', nodeNumber: 12, children: [] as any[] },
          { name: 'extra_g', nodeNumber: 99, children: [] },
        ]},
      ],
    };

    target.nodeNumber = reference.nodeNumber;
    synchronizeNodeIds(target.children[0], reference.children[0], nextId);

    expect(target.children[0].nodeNumber).toBe(68);
    expect(target.children[0].children[0].nodeNumber).toBe(71);
    expect(target.children[0].children[1].nodeNumber).toBe(100);
    expect(nextId.value).toBe(101);
  });

  test('synchronizeAnimationToModel remaps supermodel nameIndex ids onto geometry nodeNumbers', () => {
    const pelvis = makeObj('pelvis_g', 68, 3);
    const lfoot = makeObj('lfoot_g', 71, 6);
    const root = makeObj('p_bastilabb', 0, 0);
    root.add(pelvis);
    pelvis.add(lfoot);

    const nodesByName = new Map<string, OdysseyObject3D>();
    nodesByName.set('p_bastilabb', root);
    nodesByName.set('pelvis_g', pelvis);
    nodesByName.set('lfoot_g', lfoot);

    const nodesById: OdysseyObject3D[] = [];
    nodesById[0] = root;
    nodesById[68] = pelvis;
    nodesById[71] = lfoot;

    const animRoot = makeAnimNode('s_female03', 0, 0);
    const animPelvis = makeAnimNode('pelvis_g', 5, 5);
    const animFoot = makeAnimNode('lfoot_g', 12, 12);
    animRoot.children = [animPelvis];
    animPelvis.children = [animFoot];

    const anim: any = {
      name: 'walk',
      rootNode: animRoot,
      nodes: [animRoot, animPelvis, animFoot],
    };

    synchronizeAnimationToModel(anim, nodesByName, nodesById);

    const syncedPelvis = anim.nodes.find((n: any) => n.name === 'pelvis_g')!;
    const syncedFoot = anim.nodes.find((n: any) => n.name === 'lfoot_g')!;
    expect(syncedPelvis.nodeNumber).toBe(68);
    expect(syncedFoot.nodeNumber).toBe(71);
    // Original supermodel nodes untouched
    expect(animPelvis.nodeNumber).toBe(5);
    expect(animFoot.nodeNumber).toBe(12);
  });

  test('synced nodes read the source keyframes and own only their remap', () => {
    const pelvis = makeObj('pelvis_g', 68, 3);
    const root = makeObj('p_body', 0, 0);
    root.add(pelvis);
    const nodesByName = new Map<string, OdysseyObject3D>([['p_body', root], ['pelvis_g', pelvis]]);
    const nodesById: OdysseyObject3D[] = [];
    nodesById[0] = root;
    nodesById[68] = pelvis;

    const animRoot = makeAnimNode('s_male02', 0, 0);
    const animPelvis = makeAnimNode('pelvis_g', 5, 5);
    const controllers = new Map([[8, { type: 8 }]]);
    animPelvis.controllers = controllers;
    animPelvis.modelNodeCache = { shared: true };
    animRoot.children = [animPelvis];
    const anim: any = { name: 'walk', rootNode: animRoot, nodes: [animRoot, animPelvis] };

    synchronizeAnimationToModel(anim, nodesByName, nodesById);

    const synced = anim.nodes[1];
    expect(synced).not.toBe(animPelvis);
    expect(synced.controllers).toBe(controllers);
    expect(synced.name).toBe('pelvis_g');
    expect(synced.nodeNumber).toBe(68);
    // Per-model lookups are not shared with the supermodel's own node.
    expect(synced.modelNodeCache).toEqual({});
    expect(Object.keys(synced).sort()).toEqual(['children', 'modelNodeCache', 'nodeNumber']);
  });

  test('nodesById wins over name Map impostor for anim resolve', () => {
    const bodyNeck = makeObj('neck_g', 44, 56);
    const headNeck = makeObj('neck_g', 999, 10);

    const nodesByName = new Map<string, OdysseyObject3D>();
    nodesByName.set('neck_g', headNeck);

    const nodesById: OdysseyObject3D[] = [];
    nodesById[44] = bodyNeck;
    nodesById[999] = headNeck;

    const animNode = makeAnimNode('neck_g', 44, 55);

    const resolved =
      nodesById[animNode.nodeNumber] ?? nodesByName.get(animNode.name);

    expect(resolved).toBe(bodyNeck);
    expect(resolved).not.toBe(headNeck);
    expect(getMaxNodeIdFromMap(nodesById, nodesByName)).toBe(999);
  });

  test('BB-style divergence: nameIndex differs, nodeNumber shared', () => {
    const bbPelvis = makeObj('pelvis_g', 68, 3);
    const sfPelvisNi = 5;
    expect((bbPelvis as any).odysseyModelNode.nameIndex).not.toBe(sfPelvisNi);
    expect((bbPelvis as any).odysseyModelNode.nodeNumber).toBe(68);

    const nodesById: OdysseyObject3D[] = [];
    nodesById[68] = bbPelvis;
    nodesById[3] = makeObj('torso_g', 3, 16);

    expect(nodesById[sfPelvisNi]).toBeUndefined();
    expect(nodesById[68]).toBe(bbPelvis);
    expect(nodesById[3]?.name).toBe('torso_g');
  });

  test('a reference taken before the head attaches keeps the body\'s ids', () => {
    const root = makeObj('p_body', 0, 0);
    const neck = makeObj('neck_g', 40, 1);
    root.add(neck);
    const nodesByName = new Map<string, OdysseyObject3D>([['p_body', root], ['neck_g', neck]]);
    const nodesById: OdysseyObject3D[] = [root];
    nodesById[40] = neck;
    const makeAnim = (): any => {
      const animRoot = makeAnimNode('s_male02', 0, 0);
      const animNeck = makeAnimNode('neck_g', 7, 7);
      const animJaw = makeAnimNode('jaw_g', 8, 8);
      animRoot.children = [animNeck];
      animNeck.children = [animJaw];
      return { rootNode: animRoot, nodes: [animRoot, animNeck, animJaw] };
    };
    const atLoad = makeAnim();
    synchronizeAnimationToModel(atLoad, nodesByName, nodesById);

    const reference = createAnimationSyncReference(nodesByName, nodesById);
    // attachHead: the head's own neck takes the name, and brings a jaw.
    nodesByName.set('neck_g', makeObj('neck_g', 3, 1));
    nodesByName.set('jaw_g', makeObj('jaw_g', 4, 2));
    const later = makeAnim();
    synchronizeAnimationToModel(later, nodesByName, nodesById, reference);

    const ids = (anim: any) => anim.nodes.map((n: any) => n.nodeNumber);
    expect(ids(later)).toEqual(ids(atLoad));
    expect(ids(later)).toEqual([0, 40, 41]);
  });

  test('one reference serves many animations without carrying ids over', () => {
    const root = makeObj('p_body', 0, 0);
    const pelvis = makeObj('pelvis_g', 68, 3);
    root.add(pelvis);
    const nodesByName = new Map<string, OdysseyObject3D>([['p_body', root], ['pelvis_g', pelvis]]);
    const nodesById: OdysseyObject3D[] = [root];
    nodesById[68] = pelvis;
    const reference = createAnimationSyncReference(nodesByName, nodesById);
    for(let i = 0; i < 3; i++){
      const animRoot = makeAnimNode('s_male02', 0, 0);
      const animPelvis = makeAnimNode('PELVIS_G', 5, 5);
      const extra = makeAnimNode('extra_g', 6, 6);
      animRoot.children = [animPelvis, extra];
      const anim: any = { rootNode: animRoot, nodes: [animRoot, animPelvis, extra] };
      synchronizeAnimationToModel(anim, nodesByName, nodesById, reference);
      expect(anim.nodes.map((n: any) => n.nodeNumber)).toEqual([0, 68, 69]);
    }
  });
});
