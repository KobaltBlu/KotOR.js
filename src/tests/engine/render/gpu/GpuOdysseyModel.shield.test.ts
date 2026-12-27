/**
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

function cache(): GpuTextureCache {
  return {
    load: async (): Promise<null> => null,
    loadLightmap: async (): Promise<null> => null,
    animate: (): void => undefined,
    bindLightmap: (): void => undefined,
  } as unknown as GpuTextureCache;
}

function node(name: string, nameIndex: number, extra: Record<string, unknown> = {}, children: unknown[] = []): any {
  return {
    name, nameIndex, nodeNumber: nameIndex, uuid: `uuid-${name}`, nodeType: OdysseyModelNodeType.Header,
    position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children, ...extra,
  };
}

function triangle(name: string, nameIndex: number, children: unknown[] = []): any {
  return node(name, nameIndex, {
    nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh, flagRender: true,
    vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], tvectors: [[0, 0, 1, 0, 0, 1]],
    indices: [0, 1, 2], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
  }, children);
}

function mdl(name: string): OdysseyModel {
  const cap = triangle(`${name}_cap`, 2);
  const plate = triangle(`${name}_plate`, 1, [cap]);
  const root = node(name, 0, {}, [plate]);
  return {
    rootNode: root, names: [name, `${name}_plate`, `${name}_cap`], animations: [],
    geometryHeader: { modelName: name }, modelHeader: { superModelName: "NULL" },
    addChangeListener: () => (): undefined => undefined,
  } as unknown as OdysseyModel;
}

describe("energy shields", () => {
  it("cover rigid body parts, not only skins", async () => {
    const model = await GpuOdysseyModel.create(mdl("c_t3m4"), cache());
    const shells = () => { let n = 0; model.traverse((part) => { if (part.name.endsWith("_forceshield")) n++; }); return n; };
    model.setForceShield("fx_tex_01");
    expect(shells()).toBe(2);
    model.setForceShield("");
    expect(shells()).toBe(0);
  });
});
