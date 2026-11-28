/**
 * @jest-environment node
 *
 * OdysseyModel3D implements IModelHandle: game logic reads named-node poses
 * and bounds through it instead of walking the scene graph.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Box3, Matrix4, Quaternion, Vector3 } from "@math";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/runtime/ModuleLoadCoordinator", () => ({
  ModuleLoadCoordinator: { LoadModuleWithAreaTransitionFade: jest.fn() },
}));
jest.mock("@core/filesystem/ConfigClient", () => ({
  ConfigClient: { get: jest.fn(() => false) },
}));

import "@engine/module/Trigger";
import { OdysseyModel3D } from "@engine/render/three/odyssey/OdysseyModel3D";
import { OdysseyObject3D } from "@engine/render/three/odyssey/OdysseyObject3D";
import { SpellCastInstance } from "@engine/combat/SpellCastInstance";

function makeModel(){
  const model = new OdysseyModel3D();
  model.position.set(10, 0, 0);
  model.rotation.z = Math.PI / 2;

  const hand = new OdysseyObject3D();
  hand.name = 'rhand';
  hand.position.set(1, 0, 2);
  model.add(hand);
  model.rhand = hand;

  const named = new OdysseyObject3D();
  named.name = 'Gun_Barrel';
  named.position.set(0, 3, 0);
  model.add(named);
  model.nodes.set('gun_barrel', named);

  // A 2×2×2 mesh node: bounds come from its geometry's box.
  const mesh = Object.assign(new OdysseyObject3D(), {
    geometry: {
      boundingBox: { min: new Vector3(-1, -1, -1), max: new Vector3(1, 1, 1) },
      computeBoundingBox(){},
      getAttribute(): undefined { return undefined; },
    },
  });
  mesh.position.set(0, 0, 5);
  model.add(mesh);
  return { model, hand, named };
}

describe("OdysseyModel3D model handle", () => {
  it("resolves hook fields, lowercased node names, then lists in order", () => {
    const { model, hand, named } = makeModel();
    expect(model.findNode('RHAND')).toBe(hand);
    expect(model.findNode('Gun_Barrel')).toBe(named);
    expect(model.findNode(['handconjure', 'gun_barrel', 'rhand'])).toBe(named);
    expect(model.findNode(['nope', 'missing'])).toBeUndefined();
    expect(model.hasNode('lhand')).toBe(false);
  });

  it("world position / pose / matrix match the node's own world transform", () => {
    const { model, hand } = makeModel();
    const pos = new Vector3();
    expect(model.getNodeWorldPosition('rhand', pos)).toBe(true);
    const expected = hand.getWorldPosition(new Vector3());
    expect(pos.distanceTo(new Vector3(expected.x, expected.y, expected.z))).toBeLessThan(1e-9);
    // 90° yaw maps local (1,0,2) to world (10, 1, 2).
    expect(pos.x).toBeCloseTo(10, 9);
    expect(pos.y).toBeCloseTo(1, 9);
    expect(pos.z).toBeCloseTo(2, 9);

    const q = new Quaternion();
    const p2 = new Vector3();
    expect(model.getNodeWorldPose('rhand', p2, q)).toBe(true);
    const eq = hand.getWorldQuaternion(new Quaternion());
    expect(Math.abs(q.x * eq.x + q.y * eq.y + q.z * eq.z + q.w * eq.w)).toBeCloseTo(1, 9);

    const m = new Matrix4();
    expect(model.getNodeWorldMatrix('rhand', m)).toBe(true);
    expect(m.elements).toEqual(Array.from(hand.matrixWorld.elements));

    const untouched = new Vector3(7, 7, 7);
    expect(model.getNodeWorldPosition('missing', untouched)).toBe(false);
    expect(untouched.toArray()).toEqual([7, 7, 7]);
  });

  it("computeWorldBounds covers the mesh nodes' boxes in world space", () => {
    const { model } = makeModel();
    const box = model.computeWorldBounds(new Box3());
    // The box at local z 5 under a 90° yaw and a (10,0,0) offset.
    const expected = [[9, -1, 4], [11, 1, 6]];
    box.min.toArray().forEach((v, i) => expect(v).toBeCloseTo(expected[0][i], 9));
    box.max.toArray().forEach((v, i) => expect(v).toBeCloseTo(expected[1][i], 9));
  });
});

describe("SpellCastInstance projectile hook", () => {
  function hookFor(projspwnpoint: string, nodes: string[]){
    const cast: any = Object.create(SpellCastInstance.prototype);
    cast.spell = { projspwnpoint };
    cast.owner = { model: { hasNode: (names: readonly string[]) => names.some((n) => nodes.includes(n)) } };
    return (cast as any).resolveProjectileHook();
  }

  it("head casts fall back to the head hook node, then the right hand", () => {
    expect(hookFor('head', ['headhook', 'rhand'])).toContain('headhook');
    expect(hookFor('2', ['rhand'])).toContain('rhand');
    expect(hookFor('head', [])).toBeUndefined();
  });

  it("hand casts prefer handconjure", () => {
    expect(hookFor('hand', ['handconjure'])?.[0]).toBe('handconjure');
    expect(hookFor('****', ['rhand'])).toContain('rhand');
  });
});
