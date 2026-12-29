/**
 * @jest-environment node
 *
 * Models borrow their supermodel's animations as they are: one set of nodes
 * for all of them, matched to each model's bones by number.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { PositionController } from "@engine/odyssey/controllers/PositionController";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

function node(name: string, nodeNumber: number, children: unknown[] = []): any {
  return {
    name, nameIndex: nodeNumber, nodeNumber, nodeType: OdysseyModelNodeType.Header,
    position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children,
  };
}

/** A supermodel whose one animation lifts bone 7. */
const superModel = (() => {
  const bone = node("bone", 7);
  const root = node("rootdummy", 0, [bone]);
  const animNode = (n: any) => Object.assign(new OdysseyModelAnimationNode(), n);
  const animRoot = animNode(node("rootdummy", 0, [animNode(node("bone", 7))]));
  const animNodes = [animRoot, animRoot.children[0]];
  const raise = new PositionController({ type: OdysseyModelControllerType.Position, frameCount: 1, data: [{ time: 0, x: 0, y: 0, z: 3 }] } as any);
  animRoot.children[0].controllers = new Map([[OdysseyModelControllerType.Position, raise]]);
  return {
    rootNode: root, names: ["rootdummy", "bone"],
    animations: [{ name: "walk", rootNode: animRoot, nodes: animNodes, events: [], length: 1, transition: 0.25 }],
    geometryHeader: { modelName: "s_super" }, modelHeader: { superModelName: "NULL" },
  } as unknown as OdysseyModel;
})();

jest.mock("@engine/loaders/MDLLoader", () => ({
  MDLLoader: { loader: { load: async () => superModel } },
}));

import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";

const textures = {
  load: async (): Promise<null> => null,
  loadLightmap: async (): Promise<null> => null,
  animate: (): void => undefined,
  bindLightmap: (): void => undefined,
} as unknown as GpuTextureCache;

function bodyModel(boneName = "bone", boneNumber = 7): OdysseyModel {
  const bone = { ...node(boneName, boneNumber), nameIndex: 1 };
  const root = node("rootdummy", 0, [bone]);
  return {
    rootNode: root, names: ["rootdummy", boneName], animations: [],
    geometryHeader: { modelName: "body" }, modelHeader: { superModelName: "s_super" },
  } as unknown as OdysseyModel;
}

/** Where a second into the clip leaves the model's bone. */
async function boneHeight(source: OdysseyModel, name = "bone"): Promise<number> {
  const model = await GpuOdysseyModel.create(source, textures);
  model.playAnimation("walk");
  model.update(0.5);
  model.flushPose();
  return model.nodes.get(name)!.position.z;
}

describe("GpuOdysseyModel supermodel animations", () => {
  it("are the supermodel's own nodes for every model that borrows them", async () => {
    const a = await GpuOdysseyModel.create(bodyModel(), textures);
    const b = await GpuOdysseyModel.create(bodyModel("tail"), textures);
    const walk = a.animationMap.get("walk")!;
    expect(walk).not.toBe(b.animationMap.get("walk"));
    expect(walk.nodes).toBe(superModel.animations[0].nodes);
    expect(b.animationMap.get("walk")!.nodes).toBe(walk.nodes);
    expect(walk.nodes[1].nodeNumber).toBe(7);
  });

  it("move each model's bone of the same number, not of the same name", async () => {
    expect(await boneHeight(bodyModel("tail", 7), "tail")).toBe(3);
    expect(await boneHeight(bodyModel("bone", 1))).toBe(0);
  });
});
