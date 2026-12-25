/**
 * @jest-environment node
 *
 * A creature inherits hundreds of animations and plays a few: an inherited
 * animation's nodes are remapped onto the model when they are first read.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";

const mockSync = jest.fn();
jest.mock("@engine/odyssey/OdysseyNodeIdSync", () => {
  const actual = jest.requireActual("@engine/odyssey/OdysseyNodeIdSync") as Record<string, (...args: unknown[]) => unknown>;
  return { ...actual, synchronizeAnimationToModel: (...args: unknown[]) => { mockSync(); return actual.synchronizeAnimationToModel(...args); } };
});

import { MDLLoader } from "@engine/loaders/MDLLoader";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";

const node = (name: string, nodeNumber: number, nameIndex: number, children: unknown[] = []) => ({
  name, nodeNumber, nameIndex, nodeType: OdysseyModelNodeType.Header,
  position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children,
});

function body(): OdysseyModel {
  return {
    rootNode: node("p_body", 0, 0, [node("pelvis_g", 68, 1)]), names: ["p_body", "pelvis_g"], animations: [],
    geometryHeader: { modelName: "p_body" }, modelHeader: { superModelName: "s_male02" },
  } as unknown as OdysseyModel;
}

function superModel(): OdysseyModel {
  const clip = (name: string) => {
    const pelvis = node("pelvis_g", 5, 1);
    const root = node("s_male02", 0, 0, [pelvis]);
    return { name, length: 1, transition: 0.25, events: [] as unknown[], rootNode: root, nodes: [root, pelvis] };
  };
  return {
    animations: [clip("walk"), clip("run"), clip("dance")],
    geometryHeader: { modelName: "s_male02" }, modelHeader: { superModelName: "NULL" },
  } as unknown as OdysseyModel;
}

describe("inherited animations", () => {
  it("are remapped when first read, once for every instance of the model", async () => {
    const parent = superModel();
    jest.spyOn(MDLLoader.loader, "load").mockImplementation((async () => parent) as never);
    const source = body();
    const first = await GpuOdysseyModel.create(source, null as never);
    const second = await GpuOdysseyModel.create(source, null as never);
    expect(first.animations.map((a) => a.name)).toEqual(["walk", "run", "dance"]);
    expect(mockSync).toHaveBeenCalledTimes(0);

    const walk = first.animationMap.get("walk")!;
    expect(walk.nodes.map((n) => n.nodeNumber)).toEqual([0, 68]);
    expect(walk.rootNode).toBe(walk.nodes[0]);
    expect(mockSync).toHaveBeenCalledTimes(1);

    expect(second.animationMap.get("walk")!.nodes).toBe(walk.nodes);
    expect(mockSync).toHaveBeenCalledTimes(1);
    // The supermodel's own animation is left as it was.
    expect(parent.animations[0].nodes.map((n) => n.nodeNumber)).toEqual([0, 5]);
  });
});
