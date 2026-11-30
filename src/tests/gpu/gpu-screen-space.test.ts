/**
 * @jest-environment node
 *
 * Ambient occlusion, contact shadows and screen-space reflections read a
 * scene normals target the opaque surfaces write alongside their colour.
 */
import { describe, expect, it } from "@jest/globals";
import { createShaderComposer, writesSceneNormals } from "@gpu";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";
import screenSpaceSource from "@engine/render/gpu/shaders/odysseyScreenSpace.wgsl";

const defines = { USE_NORMAL: true, USE_UV: true, USE_MAP: true, MAP_BINDING: 0, USE_LIGHTING: true };
const shaders = new Set(["odysseyStatic"]);
const opaque = { shader: "odysseyStatic", transparent: false, depthWrite: true, colorWrite: true, distortionMask: false, backdrop: false };

describe("scene normals", () => {
  it("are written by opaque surfaces of a supporting shader only", () => {
    expect(writesSceneNormals(opaque, shaders)).toBe(true);
    expect(writesSceneNormals({ ...opaque, shader: "grass" }, shaders)).toBe(false);
    expect(writesSceneNormals({ ...opaque, transparent: true }, shaders)).toBe(false);
    expect(writesSceneNormals({ ...opaque, depthWrite: false }, shaders)).toBe(false);
    expect(writesSceneNormals({ ...opaque, colorWrite: false }, shaders)).toBe(false);
    expect(writesSceneNormals({ ...opaque, distortionMask: true }, shaders)).toBe(false);
    expect(writesSceneNormals({ ...opaque, backdrop: true }, shaders)).toBe(false);
  });

  it("add a second output to the surface shader only with WRITE_NORMALS", () => {
    const plain = createShaderComposer().compose(odysseyStaticSource, defines);
    expect(plain).not.toContain("FragmentOutput");
    expect(plain).toMatch(/fn fs_main\(input: VertexOutput\) -> @location\(0\) vec4<f32>/);

    const normals = createShaderComposer().compose(odysseyStaticSource, { ...defines, WRITE_NORMALS: true });
    expect(normals).toContain("@location(1) normals: vec4<f32>");
    expect(normals).toContain("out.normals = vec4<f32>(surfaceNormal, surfaceReflectivity)");
    expect(normals.match(/@fragment/g)?.length).toBe(1);
  });
});

describe("screen-space shader", () => {
  it("has every entry point the effect pipelines use", () => {
    for (const entry of ["vs_main", "fs_occlusion", "fs_reflection", "fs_composite"]) {
      expect(screenSpaceSource).toContain(`fn ${entry}(`);
    }
  });

  it("keeps its loops free of continue", () => {
    expect(screenSpaceSource).not.toMatch(/\bcontinue\b/);
  });

  it("composites without reading the normals the forward pass writes", () => {
    const start = screenSpaceSource.indexOf("fn fs_composite(");
    const body = screenSpaceSource.slice(start, screenSpaceSource.indexOf("\n}\n", start));
    expect(start).toBeGreaterThan(-1);
    expect(body).not.toContain("normalsTexture");
  });
});

describe("tone mapping shader", () => {
  it("has the exposure compute and tone mapping entry points, with no continue", async () => {
    const source = (await import("@engine/render/gpu/shaders/odysseyToneMapping.wgsl")).default as string;
    for (const entry of ["cs_exposure", "vs_main", "fs_tonemap"]) expect(source).toContain(`fn ${entry}(`);
    expect(source).not.toMatch(/\bcontinue\b/);
    // Exposure only applies once it has been measured.
    expect(source).toContain("if (params.settings.y > 0.5 && state.exposure > 0.0)");
  });
});
