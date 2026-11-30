/**
 * @jest-environment node
 *
 * Ambient occlusion, contact shadows and screen-space reflections read a
 * scene normals target the opaque surfaces write alongside their colour.
 */
import { describe, expect, it } from "@jest/globals";
import { createShaderComposer, writesSceneNormals } from "@gpu";
import { OCCLUSION_FADE_PIXELS, OCCLUSION_HISTORY_SHARE, OCCLUSION_RADIUS, occlusionDistanceFade, occlusionHistoryShare, screenSpaceNoiseFrame } from "@engine/render/gpu/GpuScreenSpace";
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
    for (const entry of ["vs_main", "fs_occlusion", "fs_occlusion_resolve", "fs_reflection", "fs_composite"]) {
      expect(screenSpaceSource).toContain(`fn ${entry}(`);
    }
  });

  it("fades occlusion out where its radius covers too few pixels", () => {
    const start = screenSpaceSource.indexOf("fn occlusion(");
    const body = screenSpaceSource.slice(start, screenSpaceSource.indexOf("\n}\n", start));
    expect(body).toContain("occlusion_distance_fade(");
    expect(screenSpaceSource).toContain(`smoothstep(${OCCLUSION_FADE_PIXELS.start.toFixed(1)}, ${OCCLUSION_FADE_PIXELS.end.toFixed(1)}, pixels)`);
  });

  it("scales the occlusion depth bias and blur tolerance with the pixel footprint", () => {
    const occlusion = screenSpaceSource.slice(screenSpaceSource.indexOf("fn occlusion("));
    expect(occlusion.slice(0, occlusion.indexOf("\n}\n"))).toContain("scene.z >= q.z + bias");
    const bias = screenSpaceSource.slice(screenSpaceSource.indexOf("fn occlusion_bias("));
    expect(bias.slice(0, bias.indexOf("\n}\n"))).toContain("pixel_footprint(p)");
    const blur = screenSpaceSource.slice(screenSpaceSource.indexOf("fn blurred_occlusion("));
    expect(blur.slice(0, blur.indexOf("\n}\n"))).toContain("pixel_footprint(p)");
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

describe("screen-space noise", () => {
  it("keeps contact shadows on a fixed pattern (their march is all or nothing)", () => {
    const start = screenSpaceSource.indexOf("fn contact_shadow(");
    const body = screenSpaceSource.slice(start, screenSpaceSource.indexOf("\nfn ", start + 1));
    expect(body).toContain("pixel_noise(pixel, 17.0)");
    expect(body).not.toContain("u.occlusion.w");
  });

  it("settles occlusion over frames under TAA, and takes each frame whole without", () => {
    expect(occlusionHistoryShare(true)).toBe(OCCLUSION_HISTORY_SHARE);
    expect(OCCLUSION_HISTORY_SHARE).toBeLessThan(0.5);
    expect(occlusionHistoryShare(false)).toBe(1);
  });

  it("keeps occlusion history only for the same surface, by distance", () => {
    const start = screenSpaceSource.indexOf("fn fs_occlusion_resolve(");
    const body = screenSpaceSource.slice(start, screenSpaceSource.indexOf("@fragment", start + 1));
    expect(body).toContain("u.previousViewProjection");
    expect(body).toContain("abs(history.g - previous.w) < tolerance");
    expect(body).toContain("mix(history.r, current, share)");
  });

  it("cycles each frame only while TAA averages it, and holds still without", () => {
    expect(new Set([0, 1, 2, 3].map((f) => screenSpaceNoiseFrame(f, true))).size).toBe(4);
    expect(new Set([0, 1, 2, 3].map((f) => screenSpaceNoiseFrame(f, false)))).toEqual(new Set([0]));
  });
});

describe("occlusion distance fade", () => {
  // A 60 degree vertical field of view on a 900 pixel tall target.
  const yy = 1 / Math.tan(Math.PI / 6);
  const height = 900;

  it("keeps full occlusion on nearby surfaces", () => {
    expect(occlusionDistanceFade(OCCLUSION_RADIUS, yy, height, -5)).toBe(1);
    expect(occlusionDistanceFade(OCCLUSION_RADIUS, yy, height, -40)).toBe(1);
  });

  it("drops it on far scenery such as a sky dome hundreds of metres out", () => {
    expect(occlusionDistanceFade(OCCLUSION_RADIUS, yy, height, -600)).toBe(0);
  });

  it("fades between the two without a step", () => {
    const mid = occlusionDistanceFade(OCCLUSION_RADIUS, yy, height, -170);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(occlusionDistanceFade(OCCLUSION_RADIUS, yy, height, -120)).toBeGreaterThan(mid);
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
