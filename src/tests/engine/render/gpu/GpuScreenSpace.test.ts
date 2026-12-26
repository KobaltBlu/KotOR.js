/**
 * @jest-environment node
 *
 * Ambient occlusion, contact shadows and screen-space reflections read a
 * scene normals target the opaque surfaces write alongside their colour.
 */
import { describe, expect, it } from "@jest/globals";
import { clearScreenBounds, createShaderComposer, expandScreenBounds, glowBlend, GPUCamera, writesSceneNormals } from "@gpu";
import { Sphere, Vector3 } from "@math";
import { OCCLUSION_FADE_PIXELS, OCCLUSION_HISTORY_SHARE, OCCLUSION_RADIUS, OCCLUSION_SAMPLES, occlusionTaps, occlusionDistanceFade, occlusionHistoryShare, ENV_LIGHT_LEVEL, heldToEnvmap, REFLECTION_CONE, REFLECTION_OFFSET_PIXELS, REFLECTION_THICKNESS, REFLECTION_THICKNESS_PIXELS, reflectionHitFade, reflectionThickness, REFLECTION_HISTORY_SHARE, REFLECTION_PYRAMID_LEVELS, reflectionBlurLevel, reflectionHistoryShare, reflectionScale, screenSpaceNoiseFrame } from "@engine/render/gpu/GpuScreenSpace";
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
    expect(normals).toContain("out.normals = vec4<f32>(normalize(surfaceNormal) * (1.0 + surfaceEnvLight), surfaceReflectivity)");
    expect(normals.match(/@fragment/g)?.length).toBe(1);
  });
});

describe("screen-space shader", () => {
  it("has every entry point the effect pipelines use", () => {
    for (const entry of ["vs_main", "fs_occlusion", "fs_occlusion_resolve", "fs_downsample", "fs_reflection", "fs_reflection_resolve", "fs_composite"]) {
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
    expect(occlusion.slice(0, occlusion.indexOf("\n}\n"))).toContain("radius, bias)");
    expect(occlusion.slice(0, occlusion.indexOf("\n}\n"))).toContain("let bias = occlusion_bias(radius, p, n)");
    expect(screenSpaceSource.slice(screenSpaceSource.indexOf("fn occlusion_taps("))).toContain("(scene >= z + bias)");
    const bias = screenSpaceSource.slice(screenSpaceSource.indexOf("fn occlusion_bias("));
    expect(bias.slice(0, bias.indexOf("\n}\n"))).toContain("pixel_footprint(p)");
    const blur = screenSpaceSource.slice(screenSpaceSource.indexOf("fn blurred_occlusion("));
    expect(blur.slice(0, blur.indexOf("\n}\n"))).toContain("pixel_footprint(p)");
  });

  it("holds the occlusion taps the engine lays out, every one of them used", () => {
    const table = (name: string) => {
      const start = screenSpaceSource.indexOf(`const ${name} =`);
      return [...screenSpaceSource.slice(start, screenSpaceSource.indexOf("\n);", start)).matchAll(/-?\d+\.\d+/g)].map((m) => Number(m[0]));
    };
    const taps = occlusionTaps();
    expect(taps).toHaveLength(OCCLUSION_SAMPLES);
    expect(screenSpaceSource).toContain(`const OCCLUSION_SAMPLES = ${OCCLUSION_SAMPLES}u;`);
    for (const [name, key] of [["TAP_COS", "cos"], ["TAP_SIN", "sin"], ["TAP_TILT", "tilt"], ["TAP_REACH", "reach"]] as const) {
      const values = table(name);
      expect(values).toHaveLength(OCCLUSION_SAMPLES);
      values.forEach((value, i) => expect(value).toBeCloseTo(taps[i][key], 6));
    }
    const start = screenSpaceSource.indexOf("fn occlusion(");
    const groups = [...screenSpaceSource.slice(start, screenSpaceSource.indexOf("\n}\n", start)).matchAll(/occlusion_taps\((\d), /g)].map((m) => Number(m[1]));
    expect(groups).toEqual([0, 1, 2]);
  });

  it("takes contact steps in whole groups of four", () => {
    const steps = Number(/const CONTACT_STEPS = (\d+)u;/.exec(screenSpaceSource)?.[1]);
    expect(steps % 4).toBe(0);
    expect(screenSpaceSource).toContain("i < CONTACT_STEPS; i += 4u");
  });

  it("leaves out only projection terms that are 0, with the temporal AA offset in", () => {
    const camera = new GPUCamera(60, 1.7, 0.1, 500);
    const m = camera.projectionMatrix.clone();
    m.elements[8] -= 0.003; m.elements[9] += 0.002;
    const inverse = m.clone().invert();
    const p = new Vector3(1.3, -0.7, -6);
    const e = m.elements, i = inverse.elements;
    // project() and view_position_at(), written out.
    const uv = [(0.5 * (e[0] * p.x + e[8] * p.z)) / -p.z + 0.5, (-0.5 * (e[5] * p.y + e[9] * p.z)) / -p.z + 0.5];
    const clip = p.clone().applyMatrix4(m);
    expect(uv[0]).toBeCloseTo(clip.x * 0.5 + 0.5, 10);
    expect(uv[1]).toBeCloseTo(0.5 - clip.y * 0.5, 10);
    const w = i[11] * clip.z + i[15];
    expect((i[0] * (uv[0] * 2 - 1) + i[12]) / w).toBeCloseTo(p.x, 6);
    expect((i[5] * (1 - uv[1] * 2) + i[13]) / w).toBeCloseTo(p.y, 6);
    expect((i[10] * clip.z + i[14]) / w).toBeCloseTo(p.z, 6);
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

describe("reflection resolution", () => {
  it("traces at half size under temporal AA and every pixel without", () => {
    expect(reflectionScale(true)).toBe(2);
    expect(reflectionScale(false)).toBe(1);
  });

  it("smooths the reflection over neighbours at a similar depth when asked", () => {
    const start = screenSpaceSource.indexOf("fn fs_composite(");
    const body = screenSpaceSource.slice(start, screenSpaceSource.indexOf("\n}\n", start));
    expect(body).toContain("if (u.depth.w > 0.5)");
    expect(body).toContain("smoothed_reflection(pixel, depth)");
    expect(screenSpaceSource).toContain("let pixel = vec2<i32>(position.xy * u.depth.z);");
  });

  it("brings the half-size reflection up by surface, not by a plain bilinear filter", () => {
    const start = screenSpaceSource.indexOf("fn fs_composite(");
    const body = screenSpaceSource.slice(start, screenSpaceSource.indexOf("\n}\n", start));
    expect(body).toContain("upsampled_reflection(pixel, depth)");
    const up = screenSpaceSource.slice(screenSpaceSource.indexOf("fn upsampled_reflection("));
    const upBody = up.slice(0, up.indexOf("\n}\n"));
    // Weighted by view distance and by normal, from the guide the resolve writes.
    expect(upBody).toContain("textureLoad(guideTexture, q, 0)");
    expect(upBody).toContain("abs(guide.r + p.z) / tolerance");
    expect(upBody).toContain("dot(guide.yzw, n)");
  });
});

describe("reflection history", () => {
  const start = screenSpaceSource.indexOf("fn fs_reflection_resolve(");
  const body = screenSpaceSource.slice(start, screenSpaceSource.indexOf("\n}\n", start));

  it("settles over frames under TAA, and takes each frame whole without", () => {
    expect(reflectionHistoryShare(true)).toBe(REFLECTION_HISTORY_SHARE);
    expect(REFLECTION_HISTORY_SHARE).toBeLessThan(0.5);
    expect(reflectionHistoryShare(false)).toBe(1);
  });

  it("is reprojected through the reflected point, where the ray hit", () => {
    expect(screenSpaceSource).toContain("vec4<f32>(select(-1.0, hi, share > 0.0))");
    expect(body).toContain("previous_uv(p + normalize(p) * hit)");
  });

  it("is kept only for the same surface, clipped to this frame's neighbourhood", () => {
    expect(body).toContain("abs(guideHistory.r - surface.z) < tolerance");
    expect(body).toContain("mix(clamp(history, lo, hi), current, share)");
    expect(body).toContain("u.temporal.w > 0.5");
  });
});

describe("glow layer", () => {
  it("sums the light and keeps the nearest depth either way depth runs", () => {
    const reversed = glowBlend("greater");
    expect(reversed.color).toEqual({ srcFactor: "one", dstFactor: "one", operation: "add" });
    expect(reversed.alpha.operation).toBe("max");
    expect(glowBlend("greater-equal").alpha.operation).toBe("max");
    expect(glowBlend("less").alpha.operation).toBe("min");
  });

  it("gives the surface shader a glow output with GLOW_LAYER, in place of the normals", () => {
    const glow = createShaderComposer().compose(odysseyStaticSource, { ...defines, GLOW_LAYER: true, WRITE_NORMALS: true });
    expect(glow).toContain("return vec4<f32>(color.rgb * color.a, input.position.z);");
    expect(glow).not.toContain("FragmentOutput");
    expect(glow.match(/@fragment/g)?.length).toBe(1);
  });

  it("is looked for along the reflection march, where the ray crosses it, only when it holds anything", () => {
    const start = screenSpaceSource.indexOf("fn fs_reflection(");
    const body = screenSpaceSource.slice(start, screenSpaceSource.indexOf("\n}\n", start));
    expect(body).toContain("textureLoad(glowTexture");
    expect(body).toContain("u.depth.y > 0.5");
    // Glow counts only where the ray passes through it between two samples.
    expect(body).toContain("before * after <= 0.0");
    // A surface counts only when the ray got behind it within the step (no smearing).
    expect(body).toContain("gap > 0.0 && gap < 2.0 * thickness");
    // Glow found with no surface hit still shows, without darkening what is there.
    expect(body).toContain("return ReflectionOutput(vec4<f32>(glowAdd, 0.0), vec4<f32>(-1.0));");
    // Steps whose stretch of screen misses the glow bounds take no glow samples.
    expect(body).toMatch(/all\(hi >= u\.glowBounds\.xy\) && all\(lo <= u\.glowBounds\.zw\)/);
  });

  it("has glow bounds last in the uniforms, matching the floats the effect writes", () => {
    const struct = screenSpaceSource.slice(screenSpaceSource.indexOf("struct ScreenUniforms"), screenSpaceSource.indexOf("};"));
    expect(struct.trim().split("\n").filter((l) => /^\s+\w+: /.test(l)).at(-1)).toContain("glowBounds: vec4<f32>");
  });
});

describe("glow screen bounds", () => {
  // A camera at the origin looking down -z, 90 degree field of view, square.
  const camera = new GPUCamera(90, 1, 0.1, 100);
  camera.update();
  const viewProjection = camera.viewProjectionMatrix;

  const bounds = () => { const b = new Float32Array(4); clearScreenBounds(b); return b; };

  it("starts empty", () => {
    const b = bounds();
    expect(b[0] > b[2] && b[1] > b[3]).toBe(true);
  });

  it("holds a small sphere straight ahead around the centre of the screen", () => {
    const b = bounds();
    expandScreenBounds(b, new Sphere(new Vector3(0, 0, -10), 0.5), viewProjection);
    expect(b[0]).toBeLessThan(0.5); expect(b[2]).toBeGreaterThan(0.5);
    expect(b[1]).toBeLessThan(0.5); expect(b[3]).toBeGreaterThan(0.5);
    expect(b[2] - b[0]).toBeLessThan(0.2);
  });

  it("puts a sphere up and to the right in the top-right of the screen (uv y down)", () => {
    const b = bounds();
    expandScreenBounds(b, new Sphere(new Vector3(5, 5, -10), 0.5), viewProjection);
    expect(b[0]).toBeGreaterThan(0.5);
    expect(b[3]).toBeLessThan(0.5);
  });

  it("grows to cover each sphere added", () => {
    const b = bounds();
    expandScreenBounds(b, new Sphere(new Vector3(-5, 0, -10), 0.5), viewProjection);
    expandScreenBounds(b, new Sphere(new Vector3(5, 0, -10), 0.5), viewProjection);
    expect(b[0]).toBeLessThan(0.3);
    expect(b[2]).toBeGreaterThan(0.7);
  });

  it("takes the whole screen for a sphere reaching behind the camera", () => {
    const b = bounds();
    expandScreenBounds(b, new Sphere(new Vector3(0, 0, -1), 2), viewProjection);
    expect(Array.from(b)).toEqual([0, 0, 1, 1]);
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

  /** The shader's filmic curve on one linear channel, with its own constants. */
  const filmicCurve = (source: string) => {
    const constant = (name: string) => Number(new RegExp(`const ${name}: f32 = ([\\d.]+);`).exec(source)?.[1]);
    const prescale = constant("FILMIC_PRESCALE"), toeEnd = constant("FILMIC_TOE_END"), pivot = constant("FILMIC_PIVOT");
    const aces = (c: number) => { const x = c * prescale; return Math.min(Math.max((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0), 1); };
    return (c: number) => {
      const t = Math.min(Math.max((c - toeEnd) / (pivot - toeEnd), 0), 1);
      return c + (aces(c) - c) * t * t * (3 - 2 * t);
    };
  };

  it("leaves shadows as authored under filmic, so dark areas do not go black", async () => {
    const source = (await import("@engine/render/gpu/shaders/odysseyToneMapping.wgsl")).default as string;
    const filmic = source.slice(source.indexOf("fn filmic("));
    expect(filmic.slice(0, filmic.indexOf("\n}\n"))).toContain("mix(color, curve, t)");
    const curve = filmicCurve(source);
    // Display 0.1 and 0.2 (a dimly lit room) come back as they went in.
    for (const display of [0.05, 0.1, 0.15]) expect(curve(display ** 2.2) ** (1 / 2.2)).toBeCloseTo(display, 3);
    expect(curve(0.2 ** 2.2) ** (1 / 2.2)).toBeGreaterThan(0.19);
    // Mid grey stays put and highlights still roll off under 1.
    expect(curve(0.18)).toBeCloseTo(0.18, 2);
    expect(curve(4)).toBeLessThan(1);
    let previous = -1;
    for (let c = 0; c <= 3; c += 0.001) { const v = curve(c); expect(v).toBeGreaterThanOrEqual(previous - 1e-9); previous = v; }
  });
});

describe("occlusion floors", () => {
  const constant = (name: string) => Number(new RegExp(`const ${name} = ([\\d.]+);`).exec(screenSpaceSource)?.[1]);

  it("never takes a pixel's light to black, even fully occluded and in a contact shadow", () => {
    const body = screenSpaceSource.slice(screenSpaceSource.indexOf("fn fs_occlusion("));
    const occlusion = body.slice(0, body.indexOf("\n}\n"));
    expect(occlusion).toContain("mix(OCCLUSION_FLOOR, 1.0, occlusion(pixel, p, n))");
    expect(occlusion).toContain("mix(CONTACT_FLOOR, 1.0, contact_shadow(pixel, p, n))");
    expect(constant("OCCLUSION_FLOOR") * constant("CONTACT_FLOOR")).toBeGreaterThanOrEqual(0.3);
  });
});

describe("reflections that look like the envmap they replace", () => {
  it("blur with distance: a hit is read from the pyramid level as wide as the cone", () => {
    expect(reflectionBlurLevel(0.05, 0.01)).toBe(0);
    // A 1 m reach at 1 cm a pixel: a 10 cm cone, about 3.3 levels.
    expect(reflectionBlurLevel(1, 0.01)).toBeCloseTo(Math.log2(10), 5);
    expect(reflectionBlurLevel(1000, 0.001)).toBe(REFLECTION_PYRAMID_LEVELS);
    expect(screenSpaceSource).toContain(`const REFLECTION_CONE = ${REFLECTION_CONE};`);
    expect(screenSpaceSource).toContain(`const REFLECTION_PYRAMID_LEVELS = ${REFLECTION_PYRAMID_LEVELS.toFixed(1)};`);
    const start = screenSpaceSource.indexOf("fn fs_reflection(");
    const body = screenSpaceSource.slice(start, screenSpaceSource.indexOf("\n}\n", start));
    expect(body).toContain("reflection_blur_level(hi, start + r * hi)");
    expect(body).toContain("textureSampleLevel(colorPyramid, linearSampler, hit.xy, max(level - 1.0, 0.0))");
  });

  it("are never brighter than the envmap, and keep their colour", () => {
    const held = heldToEnvmap([4, 2, 1], 0.5);
    const light = held[0] * 0.2126 + held[1] * 0.7152 + held[2] * 0.0722;
    expect(light).toBeCloseTo(0.5, 5);
    expect(held[0] / held[1]).toBeCloseTo(2, 5);
    // Dimmer than the envmap: left as it is.
    expect(heldToEnvmap([0.1, 0.1, 0.1], 0.5)).toEqual([0.1, 0.1, 0.1]);
    expect(heldToEnvmap([1, 1, 1], 0)).toEqual([0, 0, 0]);
    expect(screenSpaceSource).toContain("held_to_envmap(mix(sharp, soft, min(level, 1.0)), envLight)");
  });

  it("read the envmap's brightness from the stored normal's length", () => {
    expect(screenSpaceSource).toContain("let envLight = max(length(stored.xyz) - 1.0, 0.0);");
    expect(odysseyStaticSource).toContain(`const ENV_LIGHT_LEVEL = ${ENV_LIGHT_LEVEL.toFixed(1)};`);
    expect(odysseyStaticSource).toContain("textureSampleLevel(envTexture, envSampler, reflected, ENV_LIGHT_LEVEL)");
    // Every reader normalises the stored normal, so its length is free to carry it.
    for (const read of screenSpaceSource.matchAll(/\(u\.view \* vec4<f32>\(stored\.xyz, 0\.0\)\)\.xyz/g)) {
      expect(screenSpaceSource.slice(read.index! - 10, read.index!)).toContain("normalize(");
    }
  });
});

describe("reflection hits", () => {
  const start = screenSpaceSource.indexOf("fn fs_reflection(");
  const body = screenSpaceSource.slice(start, screenSpaceSource.indexOf("\n}\n", start));

  it("start a couple of the surface's own pixels off it, not a fixed distance", () => {
    expect(screenSpaceSource).toContain(`const REFLECTION_OFFSET_PIXELS = ${REFLECTION_OFFSET_PIXELS.toFixed(1)};`);
    expect(body).toContain("let start = p + n * (pixel_footprint(p) * REFLECTION_OFFSET_PIXELS * u.depth.z);");
    expect(body).not.toContain("p + n * 0.02");
  });

  it("take a surface to be a few pixels deep where the ray is, never under the minimum", () => {
    expect(screenSpaceSource).toContain(`const REFLECTION_THICKNESS_PIXELS = ${REFLECTION_THICKNESS_PIXELS.toFixed(1)};`);
    // Close up (1 mm a pixel) the minimum holds; far away (2 cm a pixel) it grows.
    expect(reflectionThickness(0.001)).toBe(REFLECTION_THICKNESS);
    expect(reflectionThickness(0.02)).toBeCloseTo(0.02 * REFLECTION_THICKNESS_PIXELS, 6);
    expect(body).toContain("let thickness = reflection_thickness(q) + span;");
  });

  it("fade out between one and two thicknesses behind, instead of dropping", () => {
    expect(reflectionHitFade(-0.01, 0.1)).toBe(0);
    expect(reflectionHitFade(0.05, 0.1)).toBe(1);
    expect(reflectionHitFade(0.15, 0.1)).toBeCloseTo(0.5, 6);
    expect(reflectionHitFade(0.2, 0.1)).toBe(0);
    expect(body).toContain("hitFade = 1.0 - smoothstep(thickness, 2.0 * thickness, gap);");
    expect(body).toContain("let confidence = hitFade * facing");
  });
});
