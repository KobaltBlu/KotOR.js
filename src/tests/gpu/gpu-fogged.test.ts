/**
 * @jest-environment node
 *
 * The MDL header's fogged flag: models that clear it (skyboxes) draw without
 * area fog on the WebGPU path, for both dynamic models and static rooms.
 */
import { describe, expect, it } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import { createShaderComposer, type Mesh } from "@gpu";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { buildGpuModel, createOdysseyMaterial, isModelFogged } from "@engine/render/gpu/GpuModelBuilder";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

const textures = {
  load: async (): Promise<null> => null,
  loadLightmap: async (): Promise<null> => null,
  animate: (): void => undefined,
  bindLightmap: (): void => undefined,
} as unknown as GpuTextureCache;

function triangle(): any {
  return {
    name: "sky", nameIndex: 1, nodeNumber: 1, nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh, flagRender: true,
    vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], tvectors: [[0, 0, 1, 0, 0, 1]],
    indices: [0, 1, 2], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
    position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children: [],
  };
}

function model(fogged: boolean | undefined): OdysseyModel {
  const root = {
    name: "root", nameIndex: 0, nodeNumber: 0, nodeType: OdysseyModelNodeType.Header,
    position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children: [triangle()],
  };
  return {
    rootNode: root, names: ["root", "sky"], animations: [] as unknown[],
    geometryHeader: { modelName: "sky" }, modelHeader: { superModelName: "NULL", fogged },
  } as unknown as OdysseyModel;
}

function meshesOf(root: { traverse(cb: (n: any) => void): void }): Mesh[] {
  const out: Mesh[] = [];
  root.traverse((n) => { if (n.isMesh) out.push(n); });
  return out;
}

describe("MDL fogged flag", () => {
  it("reads the header flag, on when the header doesn't say", () => {
    expect(isModelFogged(model(true))).toBe(true);
    expect(isModelFogged(model(false))).toBe(false);
    expect(isModelFogged(model(undefined))).toBe(true);
  });

  it("marks materials of unfogged models to skip fog", () => {
    expect(createOdysseyMaterial(triangle(), textures, [], { fogged: false }).defines.IGNORE_FOG).toBe(true);
    expect(createOdysseyMaterial(triangle(), textures, [], { fogged: false }).backdrop).toBe(true);
    expect(createOdysseyMaterial(triangle(), textures, [], { fogged: true }).backdrop).toBe(false);
    expect(createOdysseyMaterial(triangle(), textures, [], { fogged: true }).defines.IGNORE_FOG).toBeUndefined();
    expect(createOdysseyMaterial(triangle(), textures, []).defines.IGNORE_FOG).toBeUndefined();
  });

  it("applies to dynamic models from their header", async () => {
    const sky = await GpuOdysseyModel.create(model(false), textures);
    expect(sky.affectedByFog).toBe(false);
    expect(sky.meshes.every((m) => m.material.defines.IGNORE_FOG === true)).toBe(true);
    const fogged = await GpuOdysseyModel.create(model(true), textures);
    expect(fogged.affectedByFog).toBe(true);
    expect(fogged.meshes.some((m) => m.material.defines.IGNORE_FOG)).toBe(false);
  });

  it("applies to static rooms from their header", async () => {
    const sky = meshesOf(await buildGpuModel(model(false), { textures, static: true }));
    expect(sky.length).toBe(1);
    expect(sky[0].material.defines.IGNORE_FOG).toBe(true);
    const fogged = meshesOf(await buildGpuModel(model(true), { textures, static: true }));
    expect(fogged[0].material.defines.IGNORE_FOG).toBeUndefined();
  });

  it("drops the fog mix from the shader only under IGNORE_FOG", () => {
    const composer = createShaderComposer();
    const defines = { USE_NORMAL: true, USE_UV: true };
    expect(composer.compose(odysseyStaticSource, defines)).toContain("apply_fog(rgb, input.position.xy, distance)");
    const unfogged = composer.compose(odysseyStaticSource, { ...defines, IGNORE_FOG: true });
    expect(unfogged).not.toContain("apply_fog(");
    expect(unfogged).not.toContain("fogVolume");
  });
});
