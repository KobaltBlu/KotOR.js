/**
 * @jest-environment node
 *
 * What a model hands on to the models and lights it carries, and what it
 * plays when it lacks a clip.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import { DrawLayer } from "@gpu";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelClass } from "@core/enums/odyssey/OdysseyModelClass";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

const mockModels: Record<string, unknown> = {};
jest.mock("@engine/loaders/MDLLoader", () => ({
  MDLLoader: { loader: { load: async (name: string) => mockModels[name] } },
}));

import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { BoundControllerKind } from "@engine/odyssey/BoundControllerKind";

const textures = {
  load: async (): Promise<null> => null,
  loadLightmap: async (): Promise<null> => null,
  animate: (): void => undefined,
  bindLightmap: (): void => undefined,
} as unknown as GpuTextureCache;

function node(name: string, nameIndex: number, extra: Record<string, unknown> = {}, children: unknown[] = []): any {
  return {
    name, nameIndex, nodeNumber: nameIndex, uuid: `uuid-${name}`, nodeType: OdysseyModelNodeType.Header,
    position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children, ...extra,
  };
}

const mesh = (type = 0) => ({
  nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | type, flagRender: true,
  vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], tvectors: [[0, 0, 1, 0, 0, 1]],
  indices: [0, 1, 2], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
});

function mdl(name: string, options: { children?: any[]; clips?: string[]; superModel?: string; classification?: number } = {}): OdysseyModel {
  const children = options.children ?? [node("part", 1, mesh())];
  return {
    rootNode: node(name, 0, {}, children), names: [name, ...children.map((child) => child.name)],
    animations: (options.clips ?? []).map((clip) => ({ name: clip, rootNode: node(name, 0), nodes: [] as unknown[], events: [] as unknown[], length: 1, transition: 0.25 })),
    geometryHeader: { modelName: name },
    modelHeader: { superModelName: options.superModel ?? "NULL", classification: options.classification ?? 0 },
    addChangeListener: () => (): undefined => undefined,
  } as unknown as OdysseyModel;
}

const build = (source: OdysseyModel) => GpuOdysseyModel.create(source, textures);

describe("fading", () => {
  it("takes the models hung on it along", async () => {
    const [body, weapon, aura] = await Promise.all(["body", "weapon", "aura"].map((name) => build(mdl(name))));
    body.attachToHook("part", weapon);
    body.mount("part", aura);
    body.setOpacity(0.5);
    for (const model of [body, weapon, aura]) {
      expect(model.opacity).toBe(0.5);
      expect(model.meshes[0].material.opacity).toBe(0.5);
      expect(model.meshes[0].order!.fade).toBe(0.5);
    }
  });

  it("leaves a lit blade bright", async () => {
    const saber = await build(mdl("saber", { children: [node("hilt", 1, mesh()), node("blade", 2, mesh(OdysseyModelNodeType.Saber))] }));
    saber.setOpacity(0.5);
    const [hilt, blade] = saber.meshes;
    expect(hilt.material.opacity).toBe(0.5);
    expect(blade.material.opacity).toBe(1);
    expect(blade.order!.layer).toBe(DrawLayer.BLADES);
  });

  it("marks effect models to draw after other objects", async () => {
    expect((await build(mdl("fx", { classification: OdysseyModelClass.EFFECT }))).meshes[0].order!.late).toBe(true);
    expect((await build(mdl("crate", { classification: OdysseyModelClass.PLACEABLE }))).meshes[0].order!.late).toBe(false);
  });
});

it("ranks all of its lights alike", async () => {
  const lamp = node("lamp", 1, { nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Light, lightPriority: 5, radius: 3, multiplier: 1 });
  const model = await build(mdl("torch", { children: [lamp] }));
  expect(model.lights[0].priority).toBe(5);
  model.setLightPriority(3);
  expect(model.lights[0].priority).toBe(3);
});

describe("a missing clip", () => {
  it("falls back to the model's own default when nothing stands behind it", async () => {
    const bolt = await build(mdl("bolt", { clips: ["default", "travel01"] }));
    expect(bolt.playAnimationOrDefault("impact01")?.name).toBe("default");
    expect(bolt.playAnimationOrDefault("travel01")?.name).toBe("travel01");
    expect(bolt.playAnimation("impact01")).toBeUndefined();
  });

  it("falls back only to the default of the last model in the chain", async () => {
    mockModels.s_plain = mdl("s_plain", { clips: ["walk"] });
    const body = await build(mdl("body", { clips: ["default"], superModel: "s_plain" }));
    expect(body.playAnimationOrDefault("jump")).toBeUndefined();
    mockModels.s_full = mdl("s_full", { clips: ["default"] });
    const other = await build(mdl("other", { superModel: "s_full" }));
    expect(other.playAnimationOrDefault("jump")?.name).toBe("default");
  });
});

it("keeps the nodes held still out of reach of the clips", async () => {
  const model = await build(mdl("room", { children: [node("rooma", 1), node("vent", 2)] }));
  model.holdStill((source) => source.name === "rooma");
  expect(model.appliesControllerKind(BoundControllerKind.TransformPos, model.nodes.get("rooma"))).toBe(true);
  expect(model.appliesControllerKind(BoundControllerKind.TransformPos, model.nodes.get("vent"))).toBe(false);
});

it("lets the energy shell glow under Force Sight only with a glowing creature", async () => {
  const model = await build(mdl("jedi"));
  model.setForceShield("fx_tex_01");
  const shell = model.meshes[0].parent!.children.find((child) => child.name.endsWith("_forceshield")) as unknown as (typeof model.meshes)[0];
  for (let i = 0; i < 10; i++) await Promise.resolve();
  GpuOdysseyModel.forceSightActive = true;
  try {
    model.prepareFrame(0);
    expect(shell.material.blending).toBe("additive");
    model.setForceGlow(true, 0, 0, 1, 1);
    model.prepareFrame(0);
    expect(shell.material.blending).toBe("premultiplied");
    expect(shell.material.params[2] & 1).toBe(1);
  } finally {
    GpuOdysseyModel.forceSightActive = false;
  }
  model.prepareFrame(0);
  expect(shell.material.blending).toBe("additive");
});
