/**
 * @jest-environment node
 *
 * Static vertex lighting of area room meshes without a lightmap: static
 * lights that reach the mesh, linear falloff times N·L times light colour
 * times mesh diffuse (ambient-only lights: mesh ambient, no N·L), from the
 * self-illumination colour, times the vertex colours, clamped to 0-1.
 */
import { describe, expect, it } from "@jest/globals";
import { Matrix4, Vector3 } from "@math";
import { createShaderComposer } from "@gpu";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import {
  bakeStaticVertexLight,
  collectStaticVertexLights,
  takesStaticVertexLight,
  type StaticVertexLight,
} from "@engine/render/gpu/GpuStaticVertexLighting";
import type { GpuOdysseyLight } from "@engine/render/gpu/GpuOdysseyModel";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

/** One upward-facing vertex at the origin. */
function mesh(options: { selfIllum?: [number, number, number]; colors?: number[]; radius?: number } = {}) {
  const controllers = new Map();
  if (options.selfIllum) {
    const [x, y, z] = options.selfIllum;
    controllers.set(OdysseyModelControllerType.SelfIllumColor, { data: [{ x, y, z }] });
  }
  return {
    vertices: [0, 0, 0],
    normals: [0, 0, 1],
    colors: options.colors ?? [],
    diffuse: { r: 0.5, g: 1, b: 1 },
    ambient: { r: 1, g: 0.25, b: 1 },
    average: new Vector3(),
    radius: options.radius ?? 0,
    controllers,
  } as unknown as Parameters<typeof bakeStaticVertexLight>[0];
}

function light(x: number, y: number, z: number, radius: number, ambient = false): StaticVertexLight {
  return { position: new Vector3(x, y, z), radius, r: 1, g: 1, b: 1, ambient };
}

describe("static vertex lighting", () => {
  it("leaves a mesh no light reaches unlit", () => {
    expect(bakeStaticVertexLight(mesh(), new Matrix4(), [light(0, 0, 20, 10)])).toBeNull();
  });

  it("starts from the self-illumination colour", () => {
    const out = bakeStaticVertexLight(mesh({ selfIllum: [0.2, 0.3, 0.4] }), new Matrix4(), [])!;
    expect(Array.from(out)).toEqual([0.2, 0.3, 0.4].map(Math.fround));
  });

  it("adds falloff × N·L × light × diffuse", () => {
    // Straight above, halfway out: falloff 0.5, N·L 1.
    const out = bakeStaticVertexLight(mesh(), new Matrix4(), [light(0, 0, 5, 10)])!;
    expect(out[0]).toBeCloseTo(0.25);
    expect(out[1]).toBeCloseTo(0.5);
    // Off to the side at 45°: N·L ≈ 0.707.
    const side = bakeStaticVertexLight(mesh(), new Matrix4(), [light(3, 0, 3, 10)])!;
    const d = Math.hypot(3, 3);
    expect(side[1]).toBeCloseTo((1 - d / 10) * (3 / d));
  });

  it("skips lights behind the surface", () => {
    const out = bakeStaticVertexLight(mesh(), new Matrix4(), [light(0, 0, -5, 10)])!;
    expect(Array.from(out)).toEqual([0, 0, 0]);
  });

  it("lights ambient-only lights with the ambient colour and no N·L", () => {
    const out = bakeStaticVertexLight(mesh(), new Matrix4(), [light(0, 0, -5, 10, true)])!;
    expect(out[0]).toBeCloseTo(0.5);
    expect(out[1]).toBeCloseTo(0.125);
  });

  it("multiplies by vertex colours and saturates at white", () => {
    const out = bakeStaticVertexLight(mesh({ selfIllum: [3, 3, 3], colors: [0.5, 1, 1] }), new Matrix4(), [])!;
    expect(Array.from(out)).toEqual([1, 1, 1]);
    const dim = bakeStaticVertexLight(mesh({ selfIllum: [1, 1, 1], colors: [0.5, 1, 1] }), new Matrix4(), [])!;
    expect(dim[0]).toBeCloseTo(0.5);
  });

  it("places the mesh by its world transform", () => {
    const world = new Matrix4().makeTranslation(100, 0, 0);
    expect(bakeStaticVertexLight(mesh(), world, [light(0, 0, 5, 10)])).toBeNull();
    const out = bakeStaticVertexLight(mesh(), world, [light(100, 0, 5, 10)])!;
    expect(out[1]).toBeCloseTo(0.5);
  });

  it("keeps lights that reach the bounding sphere", () => {
    // The light misses the vertex but reaches the mesh: the mesh is lit (black there).
    const out = bakeStaticVertexLight(mesh({ radius: 5 }), new Matrix4(), [light(0, 0, 12, 10)]);
    expect(out && Array.from(out)).toEqual([0, 0, 0]);
  });

  it("collects static, coloured lights with colour × multiplier", () => {
    const source = (dynamicType: number, color: [number, number, number], multiplier = 2) => ({
      dynamicType, multiplier, radius: 5, isAmbient: false,
      color: { r: color[0], g: color[1], b: color[2] },
      getWorldPosition: (out: Vector3) => out.set(1, 2, 3),
    }) as unknown as GpuOdysseyLight;
    const lights = collectStaticVertexLights([source(0, [0.5, 0, 0]), source(1, [1, 1, 1]), source(0, [0, 0, 0])]);
    expect(lights).toHaveLength(1);
    expect(lights[0].r).toBe(1);
    expect(lights[0].position.toArray()).toEqual([1, 2, 3]);
  });

  it("only takes meshes without a lightmap", () => {
    expect(takesStaticVertexLight({ hasLightmap: false, textureMap2: '' })).toBe(true);
    expect(takesStaticVertexLight({ hasLightmap: true, textureMap2: 'null' })).toBe(true);
    expect(takesStaticVertexLight({ hasLightmap: true, textureMap2: 'm02aa_lm0' })).toBe(false);
  });

  it("shades with the baked vertex light instead of the scene lights", () => {
    const composer = createShaderComposer();
    const source = composer.compose(odysseyStaticSource, { USE_NORMAL: true, USE_UV: true, USE_STATIC_LIGHT: true });
    expect(source).toContain("rgb = rgb * input.staticLight;");
    expect(source).not.toContain("light_set_irradiance(frame.sceneLights.x");
  });

  it("shades meshes no static light reaches with the dynamic-only lights alone", () => {
    const composer = createShaderComposer();
    const source = composer.compose(odysseyStaticSource, { USE_NORMAL: true, USE_UV: true, USE_DYNAMIC_ONLY_LIGHTS: true, USE_ENVMAP: true });
    expect(source).toContain("rgb = rgb * clamp(surface_emission(material) + light_set_irradiance(frame.sceneLights.z, frame.sceneLights.w");
    expect(source).not.toContain("frame.ambientColor");
  });
});
