/**
 * @jest-environment node
 *
 * GpuOdysseyModel implements IModelHandle: game logic reads named-node poses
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
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import { SpellCastInstance } from "@engine/combat/SpellCastInstance";

const textures = {
  load: async (): Promise<null> => null,
  loadLightmap: async (): Promise<null> => null,
  animate: (): void => undefined,
  bindLightmap: (): void => undefined,
} as unknown as GpuTextureCache;

function node(name: string, nameIndex: number, position: Vector3, extra: Record<string, unknown> = {}, children: unknown[] = []): any {
  return {
    name, nameIndex, nodeNumber: nameIndex, nodeType: OdysseyModelNodeType.Header,
    position, quaternion: new Quaternion(), controllers: new Map(), children, ...extra,
  };
}

/** A 2×2×2 cube's corners, for a mesh node whose bounds are known. */
function cube(): Record<string, unknown> {
  const vertices = [-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1];
  return {
    nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh, flagRender: true,
    vertices, normals: vertices.map(() => 0), tvectors: [vertices.slice(0, 16).map(() => 0)],
    indices: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
  };
}

async function makeModel(){
  const hand = node("rhand", 1, new Vector3(1, 0, 2));
  const named = node("Gun_Barrel", 2, new Vector3(0, 3, 0));
  const mesh = node("box", 3, new Vector3(0, 0, 5), cube());
  const root = node("root", 0, new Vector3(), {}, [hand, named, mesh]);
  const mdl = {
    rootNode: root, names: ["root", "rhand", "Gun_Barrel", "box"], animations: [],
    geometryHeader: { modelName: "handle" }, modelHeader: { superModelName: "NULL" },
  } as unknown as OdysseyModel;
  const model = await GpuOdysseyModel.create(mdl, textures);
  model.position.set(10, 0, 0);
  model.rotation.z = Math.PI / 2;
  model.updateMatrixWorld(true);
  return { model, hand: model.nodes.get("rhand")!, named: model.nodes.get("gun_barrel")! };
}

describe("GpuOdysseyModel model handle", () => {
  it("resolves hook fields, lowercased node names, then lists in order", async () => {
    const { model, hand, named } = await makeModel();
    expect(model.findNode('RHAND')).toBe(hand);
    expect(model.rhand).toBe(hand);
    expect(model.findNode('Gun_Barrel')).toBe(named);
    expect(model.findNode(['handconjure', 'gun_barrel', 'rhand'])).toBe(named);
    expect(model.findNode(['nope', 'missing'])).toBeUndefined();
    expect(model.hasNode('lhand')).toBe(false);
  });

  it("world position / pose / matrix match the node's own world transform", async () => {
    const { model, hand } = await makeModel();
    const pos = new Vector3();
    expect(model.getNodeWorldPosition('rhand', pos)).toBe(true);
    const expected = hand.getWorldPosition(new Vector3());
    expect(pos.distanceTo(expected)).toBeLessThan(1e-9);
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

  it("computeWorldBounds covers the mesh nodes' boxes in world space", async () => {
    const { model } = await makeModel();
    const box = model.computeWorldBounds(new Box3());
    // The cube at local z 5 under a 90° yaw and a (10,0,0) offset.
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

  it("hand casts prefer handconjure, thrown ones the right hand", () => {
    expect(hookFor('hand', ['handconjure'])?.[0]).toBe('handconjure');
    expect(hookFor('throw', ['rhand', 'handconjure'])?.[0]).toBe('rhand');
    // No spawn point: from the caster's own position, not a hand.
    expect(hookFor('****', ['rhand'])).toBeUndefined();
  });
});
