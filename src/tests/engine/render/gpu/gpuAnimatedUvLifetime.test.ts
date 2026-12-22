/**
 * @jest-environment node
 *
 * MDL animated UVs belong to the model that draws them: a model keeps its UV
 * jitter until it is disposed, whenever it was built (the swoop bike is
 * built before the area view switches to the race, and its thrusters must
 * still jitter).
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import { createShaderComposer, type Material } from "@gpu";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

function thrusterModel(): OdysseyModel {
  const thruster = {
    name: "thruster_07", nameIndex: 1, nodeNumber: 1, nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh, flagRender: true,
    vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], tvectors: [[0, 0, 1, 0, 0, 1]],
    indices: [0, 1, 2], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
    position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children: [] as unknown[],
    nAnimateUV: true, fUVDirectionX: 0, fUVDirectionY: 0, fUVJitter: 0.18, fUVJitterSpeed: 1,
  };
  const root = {
    name: "v_superbike", nameIndex: 0, nodeNumber: 0, nodeType: OdysseyModelNodeType.Header,
    position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children: [thruster],
  };
  return {
    rootNode: root, names: ["v_superbike", "thruster_07"], animations: [] as unknown[],
    geometryHeader: { modelName: "v_superbike" }, modelHeader: { superModelName: "NULL" },
  } as unknown as OdysseyModel;
}

describe("animated UV lifetime", () => {
  it("registers a jittering mesh and releases it only when its model is disposed", async () => {
    const animateUV = jest.fn();
    const release = jest.fn();
    const textures = {
      load: async (): Promise<null> => null,
      loadLightmap: async (): Promise<null> => null,
      animate: (): void => undefined,
      bindLightmap: (): void => undefined,
      animateUV,
      release,
    } as unknown as GpuTextureCache;
    const model = await GpuOdysseyModel.create(thrusterModel(), textures);
    const thruster = model.meshes.find((mesh) => (mesh.userData.odysseyModelNode as { name?: string })?.name === "thruster_07");
    expect(thruster).toBeDefined();
    expect(animateUV).toHaveBeenCalledWith(thruster!.material, 0, 0, 0.18, 1);
    expect(release).not.toHaveBeenCalled();
    model.dispose();
    expect(release.mock.calls.map(([material]) => material as Material)).toContain(thruster!.material);
  });

  it("walks each vertex on its own, from the vertex index", () => {
    const composed = createShaderComposer().compose(odysseyStaticSource, { USE_NORMAL: true, USE_UV: true, USE_ANIMATED_UV: true });
    expect(composed).toContain("@builtin(vertex_index) vertex: u32");
    expect(composed).toContain("animate_uv(input.uv, materials[object.materialIndex].params2, input.vertex)");
  });
});
