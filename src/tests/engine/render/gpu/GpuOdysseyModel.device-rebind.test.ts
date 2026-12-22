/**
 * @jest-environment node
 *
 * After a lost device, a model moves onto the new device's texture cache:
 * its meshes are rebuilt in place, the model and its nodes stay the same,
 * and models hung on it follow.
 */
import { describe, expect, it } from "@jest/globals";
import { Matrix4, Quaternion, Vector3 } from "@math";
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

describe("GpuOdysseyModel.rebindDevice", () => {
  it("rebuilds every mesh on the new cache and keeps the model's nodes", async () => {
    const lost = cache();
    const model = await GpuOdysseyModel.create(mdl("body"), lost);
    const plateNode = model.nodes.get("body_plate")!;
    const oldMeshes = [...model.meshes];
    expect(oldMeshes).toHaveLength(2);
    expect(model.usesTextures(lost)).toBe(true);

    const fresh = cache();
    model.rebindDevice(fresh, undefined);

    expect(model.usesTextures(fresh)).toBe(true);
    expect(model.nodes.get("body_plate")).toBe(plateNode);
    expect(model.meshes).toHaveLength(2);
    for (const mesh of model.meshes) expect(oldMeshes).not.toContain(mesh);
    expect(plateNode.mesh && model.meshes.includes(plateNode.mesh)).toBe(true);
    // The rebuilt mesh hangs where the old one did.
    expect(plateNode.children).toContain(plateNode.mesh);
    for (const mesh of oldMeshes) expect(mesh.parent).toBeNull();
  });

  it("keeps an attached head's skin on the head's own bones and texture", async () => {
    const lost = cache();
    const headhook = node("headhook", 1);
    const body = await GpuOdysseyModel.create({
      rootNode: node("body", 0, {}, [headhook]), names: ["body", "headhook"], animations: [],
      geometryHeader: { modelName: "body" }, modelHeader: { superModelName: "NULL" },
      addChangeListener: () => (): void => undefined,
    } as unknown as OdysseyModel, lost, { textureVar: "bodytex" });
    // head: root â†’ jaw bone, and a face skinned to the jaw (slot 0 = head name 1).
    const face = node("face", 2, {
      nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Skin, flagRender: true,
      vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], tvectors: [[0, 0, 1, 0, 0, 1]],
      indices: [0, 1, 2], boneIdx: [0, -1, -1, -1, 0, -1, -1, -1, 0, -1, -1, -1], weights: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      bone_parts: [1], bone_inverse_matrix: [new Matrix4(), new Matrix4(), new Matrix4()], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
    });
    const head = await GpuOdysseyModel.create({
      rootNode: node("head", 0, {}, [node("jaw", 1), face]), names: ["head", "jaw", "face"], animations: [],
      geometryHeader: { modelName: "head" }, modelHeader: { superModelName: "NULL" },
      addChangeListener: () => (): void => undefined,
    } as unknown as OdysseyModel, lost, { textureVar: "headtex" });
    expect(body.attachHead(head)).toBe(true);
    const jaw = body.nodes.get("jaw")!;
    const faceNode = body.nodes.get("face")!;
    const bound = () => body.skins.find((s) => s.mesh === faceNode.mesh);
    expect(bound()?.bones).toEqual([jaw]);

    const loaded: string[] = [];
    const fresh = { ...cache(), load: async (name: string): Promise<null> => { loaded.push(name); return null; } } as unknown as GpuTextureCache;
    body.rebindDevice(fresh, undefined);

    expect(body.skins).toHaveLength(1);
    expect(bound()?.bones).toEqual([jaw]);
    // The face loads the head's texture, not the body's.
    expect(loaded).toContain("headtex");
    expect(loaded).not.toContain("bodytex");
  });

  it("moves models hung on it too, each rebuilt once", async () => {
    const lost = cache();
    const body = await GpuOdysseyModel.create(mdl("body"), lost);
    const weapon = await GpuOdysseyModel.create(mdl("weapon"), lost);
    body.nodes.get("body_cap")!.add(weapon);
    const weaponMeshes = [...weapon.meshes];

    const fresh = cache();
    body.rebindDevice(fresh, undefined);

    expect(weapon.usesTextures(fresh)).toBe(true);
    expect(weapon.meshes).toHaveLength(2);
    for (const mesh of weapon.meshes) expect(weaponMeshes).not.toContain(mesh);
    // The body did not take the weapon's nodes as its own.
    expect(body.meshes).toHaveLength(2);
  });
});
