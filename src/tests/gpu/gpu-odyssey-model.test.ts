/**
 * @jest-environment node
 *
 * Native WebGPU models: building the @gpu node tree from MDL data, the
 * animation manager posing those nodes, and skin palettes bound through
 * GatherBones slots.
 */
import * as fs from "fs";
import * as path from "path";
import { describe, expect, it, jest } from "@jest/globals";
import { Matrix4, Quaternion, Vector3 } from "@math";
import type { Mesh } from "@gpu";
import { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { GpuOdysseyModel, GpuOdysseyNode } from "@engine/render/gpu/GpuOdysseyModel";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

const textures = {
  load: async (): Promise<null> => null,
  loadLightmap: async (): Promise<null> => null,
  animate: (): void => undefined,
  bindLightmap: (): void => undefined,
} as unknown as GpuTextureCache;

const FIXTURES = path.resolve(__dirname, "../engine/odyssey/fixtures");

function node(name: string, nameIndex: number, extra: Record<string, unknown> = {}, children: unknown[] = []): any {
  return {
    name, nameIndex, nodeNumber: nameIndex, nodeType: OdysseyModelNodeType.Header,
    position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children, ...extra,
  };
}

/** root → bone (pivot at x=1) and a one-bone skin whose vertices follow it. */
function skinnedModel() {
  const boneRest = new Matrix4().makeTranslation(1, 0, 0);
  const skin = node("skin", 2, {
    nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Skin,
    flagRender: true,
    vertices: [1, 0, 0, 2, 0, 0, 2, 1, 0],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
    tvectors: [[0, 0, 1, 0, 1, 1]],
    indices: [0, 1, 2],
    boneIdx: [0, -1, -1, -1, 0, -1, -1, -1, 0, -1, -1, -1],
    weights: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    bone_parts: [1],
    bone_inverse_matrix: [new Matrix4(), boneRest.clone().invert(), new Matrix4()],
    textureMap1: "",
    diffuse: { r: 1, g: 1, b: 1 },
  });
  const bone = node("bone", 1, { position: new Vector3(1, 0, 0) });
  const root = node("root", 0, {}, [bone, skin]);
  return {
    rootNode: root,
    names: ["root", "bone", "skin"],
    animations: [] as OdysseyModelAnimation[],
    geometryHeader: { modelName: "test" },
    modelHeader: { superModelName: "NULL" },
  } as unknown as OdysseyModel;
}

describe("GpuOdysseyModel", () => {
  it("builds nodes and meshes from a binary MDL", async () => {
    const mdl = OdysseyModel.FromBuffers(
      new Uint8Array(fs.readFileSync(path.join(FIXTURES, "dor_ukn02.mdl"))),
      new Uint8Array(fs.readFileSync(path.join(FIXTURES, "dor_ukn02.mdx"))),
    );
    const model = await GpuOdysseyModel.create(mdl, textures);
    expect([...model.nodes.keys()]).toEqual(["dor_ukn02", "splane06"]);
    const meshes: Mesh[] = [];
    model.traverse((n) => { if ((n as Mesh).isMesh) meshes.push(n as Mesh); });
    expect(meshes.length).toBeGreaterThan(0);
    expect(meshes[0].geometry.drawCount).toBeGreaterThan(0);
    await model.ready;
    expect(meshes[0].material.visible).toBe(true);
  });

  it("is posed by the animation manager", async () => {
    const model = await GpuOdysseyModel.create(skinnedModel(), textures);
    const bone = model.nodes.get("bone")!;
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const controller = {
      type: OdysseyModelControllerType.Orientation,
      frameCount: 1,
      data: [{ time: 0, x: turn.x, y: turn.y, z: turn.z, w: turn.w, value: 1 }],
      setFrame: jest.fn((manager: any, _anim: any, data: any) => {
        manager.modelNode.quaternion.set(data.x, data.y, data.z, data.w);
        manager.markNodeTransformDirty();
      }),
      animate: jest.fn(),
    };
    const clip = {
      type: "OdysseyModelAnimation", name: "turn", length: 1, transition: 0, events: [],
      nodes: [{ name: "bone", nodeNumber: 1, controllers: new Map([[OdysseyModelControllerType.Orientation, controller]]) }],
      _position: new Vector3(), _quaternion: new Quaternion(),
    } as unknown as OdysseyModelAnimation;
    model.animationManager.updateAnimation(clip, model.animationManager.createAnimationState(), 0.016);
    expect(bone).toBeInstanceOf(GpuOdysseyNode);
    expect(bone.quaternion.angleTo(turn)).toBeLessThan(1e-6);
    expect(model.posedThisFrame).toBe(true);
  });

  it("skins vertices with their GatherBones slot", async () => {
    const model = await GpuOdysseyModel.create(skinnedModel(), textures);
    const bone = model.nodes.get("bone")!;
    let skinMesh: Mesh | undefined;
    model.traverse((n) => { if ((n as Mesh).skin) skinMesh = n as Mesh; });
    expect(skinMesh!.skin!.boneCount).toBe(1);

    // Rest pose: identity palette.
    model.update(0);
    const rest = new Matrix4().fromArray(skinMesh!.skin!.palette);
    expect(rest.equals(new Matrix4())).toBe(true);

    // Turn the bone 90° about z: (2,0,0) swings around the pivot (1,0,0) to (1,1,0).
    bone.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    bone.updateMatrix();
    model.onNodesPosed();
    model.update(0);
    const palette = new Matrix4().fromArray(skinMesh!.skin!.palette);
    const moved = new Vector3(2, 0, 0).applyMatrix4(palette);
    expect(moved.distanceTo(new Vector3(1, 1, 0))).toBeLessThan(1e-5);
    expect(skinMesh!.skin!.boundingSphere!.radius).toBeGreaterThan(0);
  });
});
