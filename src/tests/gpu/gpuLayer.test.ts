/**
 * @jest-environment node
 *
 * @gpu building blocks that run without a device: WGSL struct packing,
 * vertex layout resolution from shader reflection, shader composition,
 * render-graph ordering, pipeline caching, sorting, reversed-Z camera and
 * culling.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Matrix4, Sphere, Vector3, Vector4 } from "@math";
import {
  createShaderComposer, shaderSources, ShaderComposer, reflectVertexInputs, reflectBindings,
  resolveVertexLayout, UniformBufferLayout, createFrameUniformsLayout, createObjectUniformsLayout,
  RenderGraph, PipelineCache, RenderList, GPUCamera, isSphereVisible, detectCapabilities, indirectDrawsHang, integratedGpu, motionDepthState, forwardTargets, MOTION_ATTACHMENT,
  type RenderPassNode, type VertexAttributeSource,
} from "@gpu";

describe("UniformBufferLayout", () => {
  it("frame/object layouts match the WGSL struct offsets in common.wgsl", () => {
    const frame = createFrameUniformsLayout();
    expect(["viewProjection", "view", "projection", "cameraPosition", "time"].map((n) => frame.get(n).offset))
      .toEqual([0, 64, 128, 192, 208]);
    expect(frame.size).toBe(464);
    expect(frame.get("frustumPlanes").offset).toBe(352);
    expect(frame.get("volumetric").offset).toBe(448);
    expect(createObjectUniformsLayout().size).toBe(128);
  });

  it("applies WGSL alignment: vec3 aligns to 16, scalars pack after it, struct rounds to max align", () => {
    const layout = new UniformBufferLayout().add("a", "f32").add("b", "vec3f").add("c", "f32").add("d", "vec2f");
    expect(layout.get("a").offset).toBe(0);
    expect(layout.get("b").offset).toBe(16);
    expect(layout.get("c").offset).toBe(28); // fills the vec3's padding
    expect(layout.get("d").offset).toBe(32);
    expect(layout.size).toBe(48);
  });

  it("uniform arrays use a 16-byte stride; storage arrays use the natural stride", () => {
    expect(new UniformBufferLayout("uniform").add("x", "f32", 4).get("x").stride).toBe(16);
    expect(new UniformBufferLayout("storage").add("x", "f32", 4).get("x").stride).toBe(4);
  });

  it("writes integers as integers and pads mat3 columns", () => {
    const layout = new UniformBufferLayout().add("flags", "u32").add("count", "i32").add("m", "mat3x3f").add("lights", "vec4f", 3);
    const buffer = layout.createArrayBuffer();
    layout.write(buffer, "flags", 0xffffffff);
    layout.write(buffer, "count", -3);
    layout.write(buffer, "m", [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    layout.write(buffer, "lights", [9, 8, 7, 6], 2);
    expect(new Uint32Array(buffer, 0, 1)[0]).toBe(0xffffffff);
    expect(new Int32Array(buffer, 4, 1)[0]).toBe(-3);
    expect(Array.from(new Float32Array(buffer, layout.get("m").offset, 12))).toEqual([1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0]);
    expect(Array.from(new Float32Array(buffer, layout.get("lights").offset + 32, 4))).toEqual([9, 8, 7, 6]);
    expect(() => layout.write(buffer, "lights", [0], 3)).toThrow(RangeError);
  });
});

describe("shader composition and reflection", () => {
  it("expands includes, honours #ifdef/#else, emits defines and catches cycles", () => {
    const composer = new ShaderComposer({ a: "A\n#include <b>", b: "B" });
    const out = composer.compose("#include <a>\n#ifdef X\nyes\n#else\nno\n#endif\n#ifndef X\nnotx\n#endif", { X: true, N: 2 });
    expect(out.split("\n")).toEqual(["const X = true;", "const N = 2;", "A", "B", "yes"]);
    expect(composer.compose("#ifdef X\n#ifdef Y\nxy\n#else\nx\n#endif\n#endif", { X: 1 })).toBe("const X = 1;\nx");
    expect(() => new ShaderComposer({ a: "#include <a>" }).compose("#include <a>")).toThrow(/Circular/);
    expect(() => new ShaderComposer().compose("#include <missing>")).toThrow(/Unknown shader chunk/);
    expect(() => new ShaderComposer().compose("#ifdef X")).toThrow(/Unterminated/);
  });

  it("reflects vertex inputs by location from the composed unlit shader", () => {
    const composer = createShaderComposer();
    const plain = reflectVertexInputs(composer.compose(shaderSources.unlit));
    expect(plain.map((i) => [i.location, i.name])).toEqual([[0, "position"]]);
    const full = reflectVertexInputs(composer.compose(shaderSources.unlit, { USE_UV: true, USE_COLOR: true }));
    expect(full.map((i) => [i.location, i.name])).toEqual([[0, "position"], [1, "uv"], [2, "color"]]);
    expect(reflectVertexInputs("@vertex fn main(@location(3) p: vec3f, @builtin(vertex_index) i: u32) -> @builtin(position) vec4f { }", "main"))
      .toEqual([{ location: 3, name: "p", type: "vec3f" }]);
  });

  it("reflects bindings", () => {
    const src = createShaderComposer().compose(shaderSources.unlit);
    expect(reflectBindings(src).map((b) => [b.group, b.binding, b.name, b.addressSpace])).toEqual([
      [0, 0, "frame", "uniform"],
      [1, 0, "object", "uniform"],
    ]);
  });
});

describe("resolveVertexLayout", () => {
  const attrs = (names: string[]) => new Map<string, VertexAttributeSource>(names.map((n) => [n, { itemSize: n === "uv" ? 2 : n === "color" ? 4 : 3 }]));

  it("uses the shader's locations and packs slots without gaps when attributes are absent", () => {
    // Shader wants position@0 and color@2 (no uv): the color buffer must sit in
    // slot 1 with shaderLocation 2, and slots[] must say so.
    const inputs = [{ location: 0, name: "position", type: "vec3f" }, { location: 2, name: "color", type: "vec4f" }];
    const layout = resolveVertexLayout(inputs, attrs(["position", "normal", "color"]));
    expect(layout.slots).toEqual(["position", "color"]);
    expect(layout.buffers.map((b) => (b.attributes as GPUVertexAttribute[])[0].shaderLocation)).toEqual([0, 2]);
    expect(layout.buffers.map((b) => b.arrayStride)).toEqual([12, 16]);
  });

  it("supports aliases and interleaved sources, and keys on layout only", () => {
    const inputs = [{ location: 1, name: "uv", type: "vec2f" }];
    const layout = resolveVertexLayout(inputs, new Map([["uv0", { itemSize: 2, stride: 32, offset: 24 }]]), { uv: "uv0" });
    expect(layout.slots).toEqual(["uv0"]);
    expect(layout.buffers[0]).toEqual({ arrayStride: 32, stepMode: "vertex", attributes: [{ shaderLocation: 1, offset: 24, format: "float32x2" }] });
    expect(layout.key).toBe("1:float32x2:32:24");
  });

  it("throws when the geometry lacks an input the shader needs", () => {
    expect(() => resolveVertexLayout([{ location: 1, name: "uv", type: "vec2f" }], attrs(["position"]))).toThrow(/no 'uv' attribute/);
  });
});

describe("RenderGraph", () => {
  const pass = (name: string, log: string[], io: { reads?: string[]; writes?: string[] } = {}): RenderPassNode<void> =>
    ({ name, enabled: true, ...io, execute: () => { log.push(name); } });

  it("orders by explicit deps and by read-after-write, executes synchronously", () => {
    const log: string[] = [];
    const graph = new RenderGraph<void>()
      .addPass(pass("shadow", log, { writes: ["shadowMap"] }))
      .addPass(pass("depth", log, { writes: ["depth"] }))
      .addPass(pass("post", log, { reads: ["sceneColor"], writes: ["final"] }), ["main"])
      .addPass(pass("main", log, { reads: ["depth", "shadowMap"], writes: ["sceneColor"] }));
    expect(graph.compile().map((p) => p.name)).toEqual(["shadow", "depth", "main", "post"]);
    const result = graph.execute();
    expect(result).toBeUndefined();
    expect(log).toEqual(["shadow", "depth", "main", "post"]);
  });

  it("skips disabled passes, detects cycles and missing deps", () => {
    const log: string[] = [];
    const graph = new RenderGraph<void>().addPass(pass("a", log)).addPass(pass("b", log), ["a"]);
    graph.getPass("a")!.enabled = false;
    graph.execute();
    expect(log).toEqual(["b"]);
    expect(() => new RenderGraph<void>().addPass(pass("a", log), ["b"]).addPass(pass("b", log), ["a"]).compile()).toThrow(/cycle/);
    expect(() => new RenderGraph<void>().addPass(pass("a", log), ["zzz"]).compile()).toThrow(/does not exist/);
    expect(() => new RenderGraph<void>().addPass(pass("a", log)).addPass(pass("a", log))).toThrow(/already exists/);
  });
});

describe("PipelineCache", () => {
  it("compiles asynchronously once per key and returns undefined until ready", async () => {
    let resolve!: (p: GPURenderPipeline) => void;
    const device = { createRenderPipelineAsync: jest.fn(() => new Promise<GPURenderPipeline>((r) => { resolve = r; })) } as unknown as GPUDevice;
    const cache = new PipelineCache(device);
    const descriptor = jest.fn(() => ({}) as GPURenderPipelineDescriptor);
    expect(cache.requestRender("k", descriptor)).toBeUndefined();
    expect(cache.requestRender("k", descriptor)).toBeUndefined();
    expect(device.createRenderPipelineAsync).toHaveBeenCalledTimes(1);
    expect(cache.pendingCount).toBe(1);
    const pipeline = { label: "p" } as GPURenderPipeline;
    resolve(pipeline);
    await cache.whenIdle();
    expect(cache.requestRender("k", descriptor)).toBe(pipeline);
    expect(descriptor).toHaveBeenCalledTimes(1);
  });

  it("remembers failures instead of retrying every frame", async () => {
    const device = { createRenderPipelineAsync: jest.fn(() => Promise.reject(new Error("bad wgsl"))) } as unknown as GPUDevice;
    const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const cache = new PipelineCache(device, logger);
    cache.requestRender("k", () => ({}) as GPURenderPipelineDescriptor);
    await cache.whenIdle();
    expect(cache.requestRender("k", () => ({}) as GPURenderPipelineDescriptor)).toBeUndefined();
    expect(device.createRenderPipelineAsync).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalled();
  });
});

describe("RenderList", () => {
  it("sorts opaque by state then front-to-back, transparent back-to-front", () => {
    const list = new RenderList();
    const item = (pipelineId: number, materialId: number, depth: number) => ({ renderOrder: 0, pipelineId, materialId, depth });
    list.push(item(2, 1, 1), false);
    list.push(item(1, 2, 5), false);
    list.push(item(1, 2, 3), false);
    list.push(item(1, 1, 1), true);
    list.push(item(1, 1, 9), true);
    list.sort();
    expect(list.opaque.map((i) => [i.pipelineId, i.depth])).toEqual([[1, 3], [1, 5], [2, 1]]);
    expect(list.transparent.map((i) => i.depth)).toEqual([9, 1]);
  });
});

describe("GPUCamera", () => {
  it("maps near to depth 1 and far to depth 0 (reversed-Z, [0,1])", () => {
    const camera = new GPUCamera(60, 1, 1, 100, true);
    camera.setWorldMatrix(new Matrix4());
    const depthAt = (z: number) => {
      const v = new Vector4(0, 0, z, 1).applyMatrix4(camera.viewProjectionMatrix);
      return v.z / v.w;
    };
    expect(depthAt(-1)).toBeCloseTo(1, 6);
    expect(depthAt(-100)).toBeCloseTo(0, 6);
    expect(depthAt(-10)).toBeGreaterThan(depthAt(-50));
    expect(camera.depthCompare).toBe("greater");
    expect(camera.depthClearValue).toBe(0);
  });

  it("frustum and culling agree with the projection", () => {
    const camera = new GPUCamera(60, 1, 1, 100, true);
    camera.setWorldMatrix(new Matrix4().makeTranslation(5, 0, 0));
    expect(camera.position.toArray()).toEqual([5, 0, 0]);
    expect(camera.frustum.containsPoint(new Vector3(5, 0, -10))).toBe(true);
    expect(camera.frustum.containsPoint(new Vector3(5, 0, 10))).toBe(false);
    expect(camera.frustum.containsPoint(new Vector3(5, 0, -150))).toBe(false);
    const unit = new Sphere(new Vector3(), 1);
    expect(isSphereVisible(unit, new Matrix4().makeTranslation(5, 0, -20), camera.frustum)).toBe(true);
    expect(isSphereVisible(unit, new Matrix4().makeTranslation(5, 0, 20), camera.frustum)).toBe(false);
    // Scaled up, a sphere just behind the near plane reaches back into view.
    const behind = new Matrix4().makeTranslation(5, 0, 3);
    expect(isSphereVisible(unit, behind, camera.frustum)).toBe(false);
    expect(isSphereVisible(unit, behind.scale(new Vector3(5, 5, 5)), camera.frustum)).toBe(true);
  });
});

describe("capabilities and backend flag", () => {
  it("reads limits exposed as prototype getters", () => {
    class Limits { get maxTextureDimension2D() { return 16384; } get maxBindGroups() { return 8; } }
    const caps = detectCapabilities({ features: new Set(["texture-compression-bc"]), limits: new Limits() });
    expect(caps.maxTextureDimension2D).toBe(16384);
    expect(caps.maxBindGroups).toBe(8);
    expect(caps.textureCompressionBC).toBe(true);
    expect(caps.timestampQuery).toBe(false);
  });

  it("turns indirect draws off on Intel Gen12 integrated graphics only", () => {
    expect(indirectDrawsHang({ vendor: "intel", architecture: "gen-12lp" })).toBe(true);
    expect(indirectDrawsHang({ vendor: "intel", architecture: "xe-hpg" })).toBe(false);
    expect(indirectDrawsHang({ vendor: "nvidia", architecture: "ampere" })).toBe(false);
    expect(indirectDrawsHang(undefined)).toBe(false);
    const limits = {};
    expect(detectCapabilities({ features: new Set(), limits }, { info: { vendor: "intel", architecture: "gen-12lp" } }).indirectDraws).toBe(false);
    expect(detectCapabilities({ features: new Set(), limits }, { info: { vendor: "amd", architecture: "rdna-3" } }).indirectDraws).toBe(true);
    expect(detectCapabilities({ features: new Set(), limits }).indirectDraws).toBe(true);
  });

  it("composes the motion vector shader with last frame's shape only for skinned draws", () => {
    const composer = createShaderComposer();
    const inputs = (defines: Record<string, boolean>) => reflectVertexInputs(composer.compose(shaderSources.motion, defines)).map((i) => `${i.location}:${i.name}`);
    expect(inputs({})).toEqual(["0:position"]);
    expect(inputs({ PREVIOUS_POSITION: true })).toEqual(["0:position", "1:previousPosition"]);
    const group3 = reflectBindings(composer.compose(shaderSources.motion)).filter((b) => b.group === 3).map((b) => `${b.binding}:${b.name}`).sort();
    expect(group3).toEqual(["0:motion", "1:previousModels"]);
  });

  it("puts the motion target at its fixed slot, leaving a gap where normals are off", () => {
    expect(forwardTargets("color", null, null)).toEqual(["color"]);
    expect(forwardTargets("color", "normals", null)).toEqual(["color", "normals"]);
    expect(forwardTargets("color", null, "motion")).toEqual(["color", null, "motion"]);
    expect(forwardTargets("color", "normals", "motion")).toEqual(["color", "normals", "motion"]);
    expect(forwardTargets("color", null, "motion").indexOf("motion")).toBe(MOTION_ATTACHMENT);
  });

  it("tests motion draws against the opaque depth, read only and nudged toward the camera", () => {
    const reversed = motionDepthState("greater");
    expect(reversed).toMatchObject({ depthWriteEnabled: false, depthCompare: "greater-equal" });
    expect(reversed.depthBias!).toBeGreaterThan(0);
    const forward = motionDepthState("less");
    expect(forward).toMatchObject({ depthWriteEnabled: false, depthCompare: "less-equal" });
    expect(forward.depthBias!).toBeLessThan(0);
  });

  it("counts Intel integrated graphics as integrated, and Intel Arc and other vendors as not", () => {
    for (const architecture of ["gen-9", "gen-11", "gen-12lp", "xe-lpg", "xe2-lpg"]) {
      expect(integratedGpu({ vendor: "intel", architecture })).toBe(true);
    }
    for (const architecture of ["xe-hpg", "xe2-hpg", "gen-12hp"]) {
      expect(integratedGpu({ vendor: "intel", architecture })).toBe(false);
    }
    expect(integratedGpu({ vendor: "nvidia", architecture: "ampere" })).toBe(false);
    expect(integratedGpu(undefined)).toBe(false);
    expect(detectCapabilities({ features: new Set(), limits: {} }, { info: { vendor: "intel", architecture: "gen-12lp" } }).integrated).toBe(true);
    expect(detectCapabilities({ features: new Set(), limits: {} }).integrated).toBe(false);
  });
});
