/**
 * @jest-environment node
 *
 * Planar water reflections draw the scene from the camera mirrored in the
 * water plane, with a standard camera (so triangles keep their winding) and
 * an oblique near plane on the water. The water then reads the reflection at
 * its own pixel mirrored left to right.
 */
import { describe, expect, it } from "@jest/globals";
import { Box3, Matrix4, Vector3, Vector4 } from "@math";
import { GPUCamera, Geometry, Material, Mesh, Node, createShaderComposer } from "@gpu";
import { GLASS_REFLECTION_PLANES, GpuPlanarReflections, MAX_WATER_PLANES, PARAM_GLASS_ENVMAP_MEAN, flatPlane, glassEnvmapMean, glassPanes, horizontalPlane, mirroredCameraMatrix, obliqueProjection, pickGlassPlanes, pickWaterPlane, pickWaterPlanes, planeFacing, viewSpacePlane, waterLevel, waterPlane } from "@engine/render/gpu/GpuPlanarReflections";
import { ReflectionViews } from "@engine/render/ReflectionViews";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

function project(camera: GPUCamera, p: Vector3, matrix = camera.viewProjectionMatrix): Vector3 {
  const v = new Vector4(p.x, p.y, p.z, 1).applyMatrix4(matrix);
  return new Vector3(v.x / v.w, v.y / v.w, v.z / v.w);
}

describe("planar reflections", () => {
  const water = 2;
  const main = new GPUCamera(55, 16 / 9, 0.1, 500, true);
  main.setWorldMatrix(new Matrix4().lookAt(new Vector3(0, 0, 8), new Vector3(10, 14, 1), new Vector3(0, 0, 1)).setPosition(0, 0, 8));
  const mirrored = new GPUCamera(55, 16 / 9, 0.1, 500, true);
  mirrored.setWorldMatrix(mirroredCameraMatrix(main.matrixWorld, horizontalPlane(water)));

  it("show a point where the water it is seen in sits, mirrored left to right", () => {
    const eye = mirrored.position;
    expect(eye.toArray()).toEqual([0, 0, -4]);
    for (const q of [new Vector3(9, 15, 5), new Vector3(4, 12, 3), new Vector3(12, 10, 9)]) {
      // Where the line from the mirrored eye to q crosses the water.
      const t = (water - eye.z) / (q.z - eye.z);
      const w = eye.clone().add(q.clone().sub(eye).multiplyScalar(t));
      const seen = project(main, w);
      const reflected = project(mirrored, q);
      expect(reflected.x).toBeCloseTo(-seen.x, 5);
      expect(reflected.y).toBeCloseTo(seen.y, 5);
    }
  });

  it("clip what is under the water and keep what is above inside the depth range", () => {
    const oblique = obliqueProjection(mirrored.projectionMatrix, viewSpacePlane(mirrored.matrixWorld, horizontalPlane(water)));
    const matrix = new Matrix4().multiplyMatrices(oblique, mirrored.viewMatrix);
    const above = project(mirrored, new Vector3(9, 15, 4), matrix);
    const higher = project(mirrored, new Vector3(9, 15, 12), matrix);
    const under = project(mirrored, new Vector3(9, 15, 1), matrix);
    expect(above.z).toBeGreaterThan(0);
    expect(above.z).toBeLessThan(1);
    expect(under.z).toBeGreaterThan(1);
    // Same screen position as the plain projection: only depth changes.
    const plain = project(mirrored, new Vector3(9, 15, 4));
    expect(above.x).toBeCloseTo(plain.x, 6);
    expect(above.y).toBeCloseTo(plain.y, 6);
    expect(higher.z).toBeGreaterThanOrEqual(0);
  });

  it("keep nearer surfaces in front along a ray (reversed depth)", () => {
    const oblique = obliqueProjection(mirrored.projectionMatrix, viewSpacePlane(mirrored.matrixWorld, horizontalPlane(water)));
    const matrix = new Matrix4().multiplyMatrices(oblique, mirrored.viewMatrix);
    const eye = mirrored.position;
    const direction = new Vector3(9, 15, 6).sub(eye).normalize();
    const near = project(mirrored, eye.clone().addScaledVector(direction, 10), matrix);
    const far = project(mirrored, eye.clone().addScaledVector(direction, 20), matrix);
    expect(near.z).toBeGreaterThan(far.z);
  });

  it("mirror in a tilted plane the same way", () => {
    const plane = waterPlane([new Vector3(0, 0, 2), new Vector3(40, 0, 2.8), new Vector3(0, 40, 2), new Vector3(40, 40, 2.8), new Vector3(20, 20, 2.4)])!;
    expect(plane).not.toBeNull();
    expect(plane.normal.z).toBeGreaterThan(0.99);
    const tilted = new GPUCamera(55, 16 / 9, 0.1, 500, true);
    tilted.setWorldMatrix(mirroredCameraMatrix(main.matrixWorld, plane));
    const eye = tilted.position;
    const q = new Vector3(9, 15, 5);
    // Where the line from the mirrored eye to q crosses the plane.
    const de = plane.normal.dot(eye) + plane.constant, dq = plane.normal.dot(q) + plane.constant;
    const w = eye.clone().lerp(q, de / (de - dq));
    const seen = project(main, w), reflected = project(tilted, q);
    expect(reflected.x).toBeCloseTo(-seen.x, 4);
    expect(reflected.y).toBeCloseTo(seen.y, 4);
  });

  it("fit a gently sloped river and refuse uneven water", () => {
    const river = [];
    for (let i = 0; i < 30; i++) river.push(new Vector3(i * 3, (i % 5) * 2, 94 + i * 0.07));
    const plane = waterPlane(river)!;
    expect(plane).not.toBeNull();
    for (const p of river) expect(Math.abs(plane.normal.dot(p) + plane.constant)).toBeLessThan(0.01);
    const uneven = river.map((p, i) => new Vector3(p.x, p.y, p.z + (i % 2 ? 1 : -1)));
    expect(waterPlane(uneven)).toBeNull();
  });

  it("take the water level from the height most of the water shares", () => {
    // A river surface with sloped banks in one mesh.
    expect(waterLevel([96.1, 96.1, 96.1, 96.12, 96.1, 95.4, 94.6, 94])).toBeCloseTo(96.1, 1);
    expect(waterLevel([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toBeNull();
    expect(waterLevel([])).toBeNull();
  });

  it("read the reflection in place of the envmap only with USE_PLANAR_REFLECTION", () => {
    const defines = { USE_NORMAL: true, USE_UV: true, USE_MAP: true, MAP_BINDING: 0, USE_ENVMAP: true, ENVMAP_BINDING: 2, USE_WATER: true };
    const plain = createShaderComposer().compose(odysseyStaticSource, defines);
    expect(plain).not.toContain("planar_reflection(");
    const planar = createShaderComposer().compose(odysseyStaticSource, { ...defines, USE_PLANAR_REFLECTION: true, REFLECTIONMAP_BINDING: 4 });
    expect(planar).toContain("var reflectionTexture: texture_2d<f32>;");
    expect(planar).toContain("let planar = planar_reflection(input.position.xy, n);");
    expect(planar).toContain("env = mix(env, planar, planar_weight(input.worldPosition, normalize(input.normal), material.params5));");
  });
  it("reflect the nearest water in view, not a nearer pool behind the camera", () => {
    const flat = (x0: number, y0: number, x1: number, y1: number, z: number) => new Box3(new Vector3(x0, y0, z), new Vector3(x1, y1, z));
    const pool = { room: "plaza", box: flat(-6, -6, -2, -2, 4), plane: horizontalPlane(4) };
    const sea = { room: "sea", box: flat(5, 5, 60, 60, water), plane: horizontalPlane(water) };
    expect(pickWaterPlane([pool, sea], main)).toBe(sea.plane);
    const ahead = { ...pool, box: flat(3, 4, 6, 7, 4) };
    expect(pickWaterPlane([ahead, sea], main)).toBe(ahead.plane);
    expect(pickWaterPlane([ahead, sea], main, new Set(["sea"]))).toBe(sea.plane);
    expect(pickWaterPlane([pool], main)).toBeNull();
  });

  it("keep the sea's reflection when a nearer pool comes into view", () => {
    const flat = (x0: number, y0: number, x1: number, y1: number, z: number) => new Box3(new Vector3(x0, y0, z), new Vector3(x1, y1, z));
    const pool = { room: "plaza", box: flat(3, 4, 6, 7, 4), plane: horizontalPlane(4) };
    const sea = { room: "sea", box: flat(5, 5, 60, 60, water), plane: horizontalPlane(water) };
    const seaEdge = { room: "sea", box: flat(-60, 5, 5, 60, water), plane: horizontalPlane(water + 0.01) };
    expect(pickWaterPlanes([pool, sea, seaEdge], main)).toEqual([pool.plane, sea.plane]);
    expect(pickWaterPlanes([pool, sea], main, undefined, 1)).toEqual([pool.plane]);
    expect(MAX_WATER_PLANES).toBeGreaterThanOrEqual(2);
  });

  it("fit a window at any angle and refuse curved glass", () => {
    const window = [new Vector3(3, 10, 0), new Vector3(7, 10, 0), new Vector3(7, 10, 3), new Vector3(3, 10, 3)];
    const plane = flatPlane(window)!;
    expect(plane).not.toBeNull();
    expect(Math.abs(plane.normal.y)).toBeCloseTo(1, 6);
    for (const p of window) expect(Math.abs(plane.normal.dot(p) + plane.constant)).toBeLessThan(1e-6);
    const curved = [...window, new Vector3(5, 10.5, 1.5)];
    expect(flatPlane(curved)).toBeNull();
    expect(flatPlane([new Vector3(), new Vector3(1, 0, 0), new Vector3(2, 0, 0)])).toBeNull();
  });

  it("turn glass toward the eye on either side", () => {
    const glass = { normal: new Vector3(0, 1, 0), constant: -10 };
    expect(planeFacing(glass, new Vector3(0, 12, 0))).toBe(glass);
    const flipped = planeFacing(glass, new Vector3(0, 4, 0));
    expect(flipped.normal.y).toBe(-1);
    expect(flipped.constant).toBe(10);
  });

  it("reflect the glass in view, nearest first, up to the option's count", () => {
    const wall = (y: number, x0: number, x1: number) => ({ room: "room", box: new Box3(new Vector3(x0, y, 0), new Vector3(x1, y, 6)), plane: { normal: new Vector3(0, 1, 0), constant: -y } });
    // The camera at (0, 0, 8) looks toward (10, 14): both windows face away from it, and still reflect.
    const near = wall(10, 4, 12), far = wall(20, 8, 20);
    const planes = pickGlassPlanes([far, near], main);
    expect(planes.length).toBe(2);
    expect(planes[0].normal.y).toBe(-1);
    expect(planes[0].constant).toBe(10);
    expect(pickGlassPlanes([far, near], main, undefined, 1).length).toBe(1);
    expect(pickGlassPlanes([far, near], main, undefined, 0)).toEqual([]);
    expect(GLASS_REFLECTION_PLANES).toEqual([0, 1, 3]);
  });

  it("mirror only glass that lies in one plane, and only with Glass Reflections on", () => {
    const glass = (material: Material, points: number[][]) => {
      const geometry = new Geometry();
      geometry.setAttribute('position', new Float32Array(points.flat()), 3);
      return new Mesh(geometry, material);
    };
    const pane = new Material(); pane.transparent = true; pane.defines.USE_ENVMAP = true;
    const bent = new Material(); bent.transparent = true; bent.defines.USE_ENVMAP = true;
    const solid = new Material(); solid.defines.USE_ENVMAP = true;
    const room = new Node();
    room.add(glass(pane, [[3, 10, 0], [7, 10, 0], [7, 10, 3]]));
    room.add(glass(pane, [[8, 10, 0], [9, 10, 0], [9, 10, 3]]));
    room.add(glass(bent, [[3, 12, 0], [7, 12, 0], [7, 12, 3]]));
    room.add(glass(bent, [[3, 14, 0], [3, 18, 0], [3, 18, 3]]));
    room.add(glass(solid, [[3, 10, 0], [7, 10, 0], [7, 10, 3]]));
    const reflections = new GpuPlanarReflections({} as GPUDevice);
    reflections.addRoom("room", room);
    expect(reflections.glassSurfaceCount).toBe(2);
    expect(reflections.surfaceCount).toBe(0);
    reflections.clear();
    expect(reflections.glassSurfaceCount).toBe(0);
  });

  it("find the flat panes of a bay window, and give up on a curved one", () => {
    // Three panes, the outer two turned 30 degrees: two triangles each.
    const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
    const points = [
      [-2, 0, 0], [0, 0, 0], [0, 0, 2], [-2, 0, 2],
      [-2 - 2 * c, -2 * s, 0], [-2 - 2 * c, -2 * s, 2],
      [2, 0, 0], [2, 0, 2], [2 + 2 * c, -2 * s, 0], [2 + 2 * c, -2 * s, 2],
    ].map(([x, y, z]) => new Vector3(x, y, z));
    // Middle pane split between the first and last triangles, plus a sliver.
    const index = [0, 1, 2, 4, 0, 3, 1, 6, 7, 4, 3, 5, 6, 8, 9, 0, 2, 3, 1, 1, 2];
    const panes = glassPanes(points, index, 0, index.length)!;
    expect(panes.map((pane) => pane.triangles)).toEqual([[0, 2, 5, 6], [1, 3], [4]]);
    expect(Math.abs(panes[0].plane.normal.y)).toBeCloseTo(1);
    expect(glassPanes(points, index, 0, index.length, 2)).toBeNull();
    expect(glassPanes(points, [0, 0, 0], 0, 3)).toBeNull();
  });

  it("split a bay window into a mesh and material per pane, and put it back on clear", () => {
    const geometry = new Geometry();
    geometry.setAttribute('position', new Float32Array([0, 0, 0, 2, 0, 0, 2, 0, 2, 2, 0, 0, 3, -1, 0, 3, -1, 2, 2, 0, 2, 0, 0, 2]), 3);
    // Triangles: front, side, side, front.
    geometry.setIndex([0, 1, 2, 3, 4, 5, 3, 5, 6, 0, 2, 7]);
    const source = new Material(); source.transparent = true; source.defines.USE_ENVMAP = true; source.params[3] = 0.5;
    const window = new Mesh(geometry, source);
    const room = new Node();
    room.add(window);
    const reflections = new GpuPlanarReflections({} as GPUDevice);
    reflections.addRoom("room", room);
    expect(reflections.glassSurfaceCount).toBe(2);
    expect(Array.from(geometry.index!)).toEqual([0, 1, 2, 0, 2, 7, 3, 4, 5, 3, 5, 6]);
    expect(window.drawRange).toEqual({ start: 0, count: 6 });
    expect(window.material).not.toBe(source);
    expect(window.material.params[3]).toBe(0.5);
    const pane = window.children[0] as Mesh;
    expect(pane.geometry).toBe(geometry);
    expect(pane.drawRange).toEqual({ start: 6, count: 6 });
    expect(pane.queryOcclusion).toBe(true);
    // The model changes the original material: the panes follow.
    source.params[3] = 0.25; source.markDataChanged();
    reflections.update({ occlusion: null } as never, new GPUCamera(55, 1, 0.1, 100, true), undefined, 4, 4);
    expect(pane.material.params[3]).toBe(0.25);
    reflections.clear();
    expect(window.material).toBe(source);
    expect(window.drawRange).toBeNull();
    expect(window.children.length).toBe(0);
  });

  it("draw what the window's room sees in its reflection, not only the player's rooms", () => {
    const geometry = new Geometry();
    geometry.setAttribute('position', new Float32Array([-2, 5, 0, 2, 5, 0, 2, 5, 3]), 3);
    const material = new Material(); material.transparent = true; material.defines.USE_ENVMAP = true;
    const room = new Node();
    room.add(new Mesh(geometry, material));
    const device = { createTexture: () => ({ createView: () => ({}), destroy() {} }) } as unknown as GPUDevice;
    const reflections = new GpuPlanarReflections(device);
    reflections.addRoom("walkway", room, () => ["far"]);
    reflections.glassPlanes = 1;
    const drawn: string[][] = [];
    const renderer = { occlusion: null as null, sceneFormat: 'rgba16float', renderStatic: (_c: unknown, _t: unknown, groups: Set<string>) => { drawn.push([...groups]); } };
    const camera = new GPUCamera(55, 1, 0.1, 100, true);
    camera.setWorldMatrix(new Matrix4().lookAt(new Vector3(0, 0, 1.5), new Vector3(0, 5, 1.5), new Vector3(0, 0, 1)).setPosition(0, 0, 1.5));
    reflections.update(renderer as never, camera, new Set(["walkway", "hall"]), 8, 8);
    expect(drawn).toEqual([["walkway", "hall", "far"]]);
    expect(ReflectionViews.drawsRoom("far")).toBe(true);
    expect(ReflectionViews.drawsRoom("cellar")).toBe(false);
    reflections.clear();
    expect(ReflectionViews.drawsRoom("far")).toBe(false);
  });

  it("pick the envmap brightness of the side of the glass being seen", () => {
    const envmap = { normal: new Vector3(0, 1, 0), means: [0.3, 0.6] as [number, number] };
    expect(glassEnvmapMean(envmap, new Vector3(0, 1, 0))).toBe(0.3);
    expect(glassEnvmapMean(envmap, new Vector3(0, -1, 0))).toBe(0.6);
    expect(glassEnvmapMean({ ...envmap, means: null }, new Vector3(0, 1, 0))).toBe(-1);
    expect(glassEnvmapMean(undefined, new Vector3(0, 1, 0))).toBe(-1);
  });

  it("scale glass to its envmap's brightness once measured, on a mipped reflection", async () => {
    const points = [[-2, 5, 0], [2, 5, 0], [2, 5, 3]];
    const geometry = new Geometry();
    geometry.setAttribute('position', new Float32Array(points.flat()), 3);
    const material = new Material(); material.transparent = true; material.defines.USE_ENVMAP = true;
    material.setTexture('envMap', { texture: { createView: () => ({}) } as never, dimension: 'cube' });
    const room = new Node();
    room.add(new Mesh(geometry, material));
    // Envmap luminance sums and weights: 0.3 on the side the plane normal points to, 0.6 on the other.
    const sums = new Float32Array([0.3, 1, 0.6, 1]);
    let mapped!: () => void;
    const mappedPromise = new Promise<void>((resolve) => { mapped = resolve; });
    const targets: GPUTextureDescriptor[] = [];
    const device = {
      createTexture: (descriptor: GPUTextureDescriptor) => { targets.push(descriptor); return { createView: () => ({}), destroy() {} }; },
      createShaderModule: () => ({}),
      createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
      createSampler: () => ({}),
      createBindGroup: () => ({}),
      createBuffer: () => ({ destroy() {}, unmap() {}, getMappedRange: () => sums.buffer, mapAsync: () => { mapped(); return Promise.resolve(); } }),
      createCommandEncoder: () => ({ beginComputePass: () => ({ setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} }), copyBufferToBuffer() {}, finish: () => ({}) }),
      queue: { writeBuffer() {}, submit() {} },
    } as unknown as GPUDevice;
    (globalThis as { GPUMapMode?: unknown }).GPUMapMode ??= { READ: 1 };
    const reflections = new GpuPlanarReflections(device);
    reflections.addRoom("walkway", room);
    reflections.glassPlanes = 1;
    const renderer = { occlusion: null as null, sceneFormat: 'rgba16float', renderStatic() {} };
    const camera = new GPUCamera(55, 1, 0.1, 100, true);
    camera.setWorldMatrix(new Matrix4().lookAt(new Vector3(0, 0, 1.5), new Vector3(0, 5, 1.5), new Vector3(0, 0, 1)).setPosition(0, 0, 1.5));
    reflections.update(renderer as never, camera, undefined, 8, 8);
    // Not measured yet: the reflection shows as drawn.
    expect(material.params[PARAM_GLASS_ENVMAP_MEAN]).toBe(-1);
    expect(targets[0].mipLevelCount).toBe(3);
    await mappedPromise;
    await Promise.resolve();
    reflections.update(renderer as never, camera, undefined, 8, 8);
    // The eye is on the -y side of the glass.
    const front = flatPlane(points.map(([x, y, z]) => new Vector3(x, y, z)))!.normal.y < 0;
    expect(material.params[PARAM_GLASS_ENVMAP_MEAN]).toBeCloseTo(front ? 0.3 : 0.6);
    reflections.clear();
  });

  it("read glass reflections unrippled, without the water plane test", () => {
    const defines = { USE_NORMAL: true, USE_UV: true, USE_MAP: true, MAP_BINDING: 0, USE_ENVMAP: true, ENVMAP_BINDING: 2, USE_PLANAR_REFLECTION: true, REFLECTIONMAP_BINDING: 4 };
    const glass = createShaderComposer().compose(odysseyStaticSource, defines);
    expect(glass).toContain("env = glass_reflection(planar_reflection(input.position.xy, vec3<f32>(0.0)), env, material.params3.y);");
    expect(glass).not.toContain("planar_weight(input.worldPosition");
  });
});
