/**
 * @jest-environment node
 *
 * Instances of one MDL share the supermodel animations remapped onto it,
 * rather than each cloning the whole chain.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

function node(name: string, nodeNumber: number, children: unknown[] = []): any {
  return {
    name, nameIndex: nodeNumber, nodeNumber, nodeType: OdysseyModelNodeType.Header,
    position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children,
  };
}

/** A supermodel whose one animation names the bones by different ids than the model. */
const superModel = (() => {
  const bone = node("bone", 7);
  const root = node("rootdummy", 0, [bone]);
  const animNode = (n: any) => Object.assign(new OdysseyModelAnimationNode(), n);
  const animRoot = animNode(node("rootdummy", 0, [animNode(node("bone", 7))]));
  const animNodes = [animRoot, animRoot.children[0]];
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

function bodyModel(boneName = "bone"): OdysseyModel {
  const root = node("rootdummy", 0, [node(boneName, 1)]);
  return {
    rootNode: root, names: ["rootdummy", boneName], animations: [],
    geometryHeader: { modelName: "body" }, modelHeader: { superModelName: "s_super" },
  } as unknown as OdysseyModel;
}

describe("GpuOdysseyModel supermodel animations", () => {
  it("shares one remapped node set between instances of the same MDL", async () => {
    const mdl = bodyModel();
    const a = await GpuOdysseyModel.create(mdl, textures);
    const b = await GpuOdysseyModel.create(mdl, textures);
    const walkA = a.animationMap.get("walk")!;
    const walkB = b.animationMap.get("walk")!;
    expect(walkA).not.toBe(walkB);
    expect(walkA.nodes).toBe(walkB.nodes);
    // Remapped onto the body's ids, without touching the supermodel's own nodes.
    expect(walkA.nodes[1].nodeNumber).toBe(1);
    expect(superModel.animations[0].nodes[1].nodeNumber).toBe(7);
  });

  it("remaps again for a model with a different hierarchy", async () => {
    const a = await GpuOdysseyModel.create(bodyModel(), textures);
    const other = await GpuOdysseyModel.create(bodyModel("tail"), textures);
    expect(other.animationMap.get("walk")!.nodes).not.toBe(a.animationMap.get("walk")!.nodes);
  });

  it("poses each instance's own nodes from the shared animation", async () => {
    const mdl = bodyModel();
    const a = await GpuOdysseyModel.create(mdl, textures);
    const b = await GpuOdysseyModel.create(mdl, textures);
    const animNode = a.animationMap.get("walk")!.nodes[1];
    expect(animNode.getNode(animNode, a)).toBe(a.nodes.get("bone"));
    expect(animNode.getNode(animNode, b)).toBe(b.nodes.get("bone"));
  });
});
