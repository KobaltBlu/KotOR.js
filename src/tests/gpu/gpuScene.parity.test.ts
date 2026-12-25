/**
 * @jest-environment node
 *
 * Phase 3 renderer pieces that run without a GPU: the scene node against
 * transforms recorded from three.js r186's Object3D, geometry bounds, ObjectData/MaterialData packing,
 * static bundle bookkeeping and the basic shader's reflected inputs.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Euler, Frustum, Matrix3, Matrix4, Quaternion, Sphere, Vector3, WebGPUCoordinateSystem } from "@math";
import { golden } from "../helpers/golden";
import {
  Node, Group, Mesh, Geometry, Material, ObjectDataBuffer, MaterialRegistry, StaticBundles,
  OBJECT_DATA_STRIDE, MATERIAL_DATA_STRIDE, writeNormalMatrix, createShaderComposer, shaderSources,
  reflectVertexInputs, type BundleRecorder,
} from "@gpu";

const G = golden("gpu-scene");

/** Deterministic PRNG so failures reproduce. */
function rng(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

function expectMatrixClose(a: ArrayLike<number>, b: ArrayLike<number>, digits = 5): void {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) expect(a[i]).toBeCloseTo(b[i], digits);
}

function fakeDevice() {
  const writes: { offset: number; size: number }[] = [];
  const device = {
    createBuffer: jest.fn((d: GPUBufferDescriptor) => ({ size: d.size, destroy: jest.fn() })),
    queue: {
      writeBuffer: jest.fn((_b: unknown, offset: number, _data: unknown, _dataOffset?: number, size?: number) => {
        writes.push({ offset, size: size ?? 0 });
      }),
    },
  };
  return { device: device as unknown as GPUDevice, writes, raw: device };
}

describe("scene Node parity with THREE.Object3D", () => {
  /** A random 24-node hierarchy: each node's parent index, position, rotation and scale. */
  function layout(seed: number) {
    const rand = rng(seed);
    const nodes: { parent: number; p: [number, number, number]; r: [number, number, number]; s: [number, number, number] }[] = [];
    for (let i = 1; i < 24; i++) {
      const parent = Math.floor(rand() * i);
      const p: [number, number, number] = [rand() * 10 - 5, rand() * 10 - 5, rand() * 10 - 5];
      const r: [number, number, number] = [rand() * 6, rand() * 6, rand() * 6];
      const s: [number, number, number] = [0.5 + rand(), 0.5 + rand(), 0.5 + rand()];
      nodes.push({ parent, p, r, s });
    }
    return nodes;
  }

  function build<T extends { add(child: T): unknown; position: { set(x: number, y: number, z: number): unknown }; rotation: { set(x: number, y: number, z: number): unknown }; scale: { set(x: number, y: number, z: number): unknown } }>(seed: number, make: () => T): T[] {
    const list: T[] = [make()];
    for (const { parent, p, r, s } of layout(seed)) {
      const node = make();
      node.position.set(...p);
      node.rotation.set(...r);
      node.scale.set(...s);
      list[parent].add(node);
      list.push(node);
    }
    return list;
  }

  it("updateMatrixWorld matches over a random hierarchy", () => {
    const ours = build(7, () => new Node());
    ours[0].updateMatrixWorld(true);
    const expected = G() as number[][];
    for (let i = 0; i < ours.length; i++) expectMatrixClose(ours[i].matrixWorld.elements, expected[i], 4);
  });

  it("updateWorldMatrix(parents, children) matches from a leaf", () => {
    const ours = build(11, () => new Node());
    const leaf = ours.length - 1;
    ours[leaf].position.x += 1;
    ours[leaf].updateWorldMatrix(true, true);
    const expected = G() as number[];
    expectMatrixClose(ours[leaf].matrixWorld.elements, expected, 4);
  });

  it("attach keeps the world transform like three", () => {
    const ours = build(3, () => new Node());
    ours[0].updateMatrixWorld(true);
    ours[5].attach(ours[17]);
    ours[0].updateMatrixWorld(true);
    const expected = G() as { position: number[]; quaternion: number[]; world: number[] };
    expectMatrixClose(ours[17].position.toArray(), expected.position, 4);
    expectMatrixClose(ours[17].quaternion.toArray(), expected.quaternion, 4);
    expectMatrixClose(ours[17].matrixWorld.elements, expected.world, 4);
  });

  it("lookAt, rotation/quaternion sync and localToWorld match", () => {
    const a = new Node();
    a.position.set(1, 2, 3);
    a.lookAt(new Vector3(-4, 5, 9));
    a.updateMatrixWorld();
    const expected = G() as { quaternion: number[]; rotation: number[]; local: number[] };
    expectMatrixClose(a.quaternion.toArray(), expected.quaternion);
    expectMatrixClose([a.rotation.x, a.rotation.y, a.rotation.z], expected.rotation);
    expectMatrixClose(a.localToWorld(new Vector3(1, 1, 1)).toArray(), expected.local);
  });

  it("pivot rotates about the local point", () => {
    const a = new Node();
    a.pivot = new Vector3(1, 0, 0);
    a.rotation.z = Math.PI;
    a.updateMatrixWorld();
    // The pivot point itself stays put; the origin swings to (2, 0, 0).
    expectMatrixClose(a.localToWorld(new Vector3(1, 0, 0)).toArray(), [1, 0, 0]);
    expectMatrixClose(a.localToWorld(new Vector3(0, 0, 0)).toArray(), [2, 0, 0]);
  });

  it("traverseVisible skips hidden subtrees and getObjectByName finds descendants", () => {
    const root = new Group();
    const hidden = new Group();
    hidden.visible = false;
    const child = new Node();
    child.name = "hook";
    hidden.add(child);
    root.add(hidden, new Node());
    const seen: Node[] = [];
    root.traverseVisible((n) => seen.push(n));
    expect(seen).toHaveLength(2);
    expect(root.getObjectByName("hook")).toBe(child);
  });
});

describe("Geometry", () => {
  it("computes bounds from interleaved positions and tracks revision/version", () => {
    const g = new Geometry();
    // xyz + uv interleaved (5 floats per vertex).
    const data = new Float32Array([0, 0, 0, 9, 9, 2, 0, 0, 9, 9, 0, 4, 0, 9, 9]);
    g.setAttribute("position", data, 3, { stride: 20, offset: 0 });
    g.setAttribute("uv", data, 2, { stride: 20, offset: 12 });
    expect(g.vertexCount).toBe(3);
    const box = g.computeBoundingBox();
    expect(box.max.toArray()).toEqual([2, 4, 0]);
    const sphere = g.computeBoundingSphere();
    expect(sphere.center.toArray()).toEqual([1, 2, 0]);
    expect(sphere.radius).toBeCloseTo(Math.sqrt(5));
    const revision = g.revision;
    g.markDataChanged();
    expect(g.revision).toBe(revision);
    expect(g.boundingSphere).toBeNull();
    g.drawRange.count = 2;
    expect(g.drawCount).toBe(2);
  });

  it("an empty geometry has a negative-radius sphere", () => {
    expect(new Geometry().computeBoundingSphere().radius).toBe(-1);
  });
});

describe("ObjectData / MaterialData packing", () => {
  it("writeNormalMatrix equals Matrix3.getNormalMatrix padded to mat4", () => {
    const m = new Matrix4().compose(new Vector3(3, -2, 1), new Quaternion().setFromEuler(new Euler(0.3, 1.1, -0.7)), new Vector3(2, 0.5, 3));
    const expected = new Matrix3().getNormalMatrix(m).elements;
    const out = new Float32Array(16);
    writeNormalMatrix(m.elements, out, 0);
    expectMatrixClose([out[0], out[1], out[2], out[4], out[5], out[6], out[8], out[9], out[10]], expected);
    expect([out[3], out[7], out[11], out[12], out[13], out[14], out[15]]).toEqual([0, 0, 0, 0, 0, 0, 1]);
  });

  it("strides match the WGSL structs", () => {
    expect(OBJECT_DATA_STRIDE).toBe(160);
    expect(MATERIAL_DATA_STRIDE).toBe(144);
  });

  it("ObjectDataBuffer stages fields at their offsets and bumps generation on growth", () => {
    const { device, writes } = fakeDevice();
    const objects = new ObjectDataBuffer(device, 2);
    const m = new Matrix4().makeTranslation(1, 2, 3);
    objects.write(1, m, new Sphere(new Vector3(4, 5, 6), 7), 9, 3);
    const staged = objects.readStaged(1);
    expect(staged.model).toEqual(Array.from(m.elements));
    expect(staged.bounds).toEqual([4, 5, 6, 7]);
    expect(staged.materialIndex).toBe(9);
    expect(staged.flags).toBe(3);
    expect(objects.ensureCapacity(2)).toBe(false);
    expect(objects.ensureCapacity(5)).toBe(true);
    expect(objects.capacity).toBe(8);
    expect(objects.generation).toBe(1);
    expect(objects.readStaged(1).materialIndex).toBe(9); // kept across growth
    objects.upload(1, 2);
    expect(writes.at(-1)).toEqual({ offset: OBJECT_DATA_STRIDE, size: 2 * OBJECT_DATA_STRIDE });
  });

  it("MaterialRegistry keeps stable slots, re-stages on version change and reuses freed slots", () => {
    const { device, writes } = fakeDevice();
    const registry = new MaterialRegistry(device, 1);
    const a = new Material();
    const b = new Material();
    expect(registry.acquire(a)).toBe(0);
    expect(registry.acquire(b)).toBe(1); // grows
    expect(registry.generation).toBe(1);
    registry.flush();
    expect(writes.at(-1)).toEqual({ offset: 0, size: 2 * MATERIAL_DATA_STRIDE });
    writes.length = 0;
    registry.acquire(a);
    registry.flush();
    expect(writes).toHaveLength(0); // unchanged material: no upload
    a.opacity = 0.5;
    a.markDataChanged();
    registry.acquire(a);
    registry.flush();
    expect(writes).toEqual([{ offset: 0, size: MATERIAL_DATA_STRIDE }]);
    registry.release(a);
    expect(registry.acquire(new Material())).toBe(0);
  });

  it("Material state changes are tracked separately from data", () => {
    const m = new Material();
    const key = m.pipelineStateKey();
    m.color.set(0xff0000);
    m.markDataChanged();
    expect(m.pipelineStateKey()).toBe(key);
    m.transparent = true;
    m.markStateChanged();
    expect(m.pipelineStateKey()).not.toBe(key);
    expect(m.stateVersion).toBe(1);
  });

  it("A distortion-mask material selects its own pipeline", () => {
    const m = new Material();
    const key = m.pipelineStateKey();
    m.distortionMask = true;
    expect(m.pipelineStateKey()).not.toBe(key);
    m.distortionMask = false;
    expect(m.pipelineStateKey()).toBe(key);
  });
});

describe("StaticBundles", () => {
  function setup() {
    const token = {};
    const recorded: number[][] = [];
    let current: number[] = [];
    const recorder: BundleRecorder = {
      drawToken: () => token,
      materialIndex: () => 0,
      touchGeometry: () => {},
      localSphere: (mesh) => mesh.geometry.computeBoundingSphere(),
      writeObject: jest.fn(),
      sortKey: () => 0,
      createEncoder: () => { current = []; recorded.push(current); return { finish: () => ({}) } as unknown as GPURenderBundleEncoder; },
      recordDraw: (_e, _m, index) => { current.push(index); return "drawn"; },
    };
    const mesh = (x: number) => {
      const g = new Geometry().setAttribute("position", new Float32Array([0, 0, 0, 1, 1, 1]), 3);
      const m = new Mesh(g, new Material());
      m.position.x = x;
      m.updateMatrixWorld();
      return m;
    };
    return { recorder, recorded, mesh };
  }

  it("assigns a contiguous static prefix per group and only rebuilds on change", () => {
    const { recorder, recorded, mesh } = setup();
    const bundles = new StaticBundles();
    const room1 = [mesh(0), mesh(1)];
    const room2 = [mesh(10)];
    const lists = new Map<string | number, Mesh[]>([["r1", room1], ["r2", room2]]);
    expect(bundles.sync(lists, recorder)).toBe(true);
    expect(bundles.staticCount).toBe(3);
    bundles.record(recorder, ["fbg"]);
    expect(recorded).toEqual([[0, 1], [2]]);

    expect(bundles.sync(lists, recorder)).toBe(false);
    bundles.record(recorder, ["fbg"]);
    expect(recorded).toHaveLength(2); // nothing re-recorded

    bundles.record(recorder, ["fbg2"]); // shared resource changed
    expect(recorded).toHaveLength(4);

    room1[0].markStaticChanged();
    expect(bundles.sync(lists, recorder)).toBe(true);
  });

  it("looks at nothing while nothing changed, and notices every change that matters", () => {
    const { recorder, mesh } = setup();
    let format = "a";
    const tokens = new Map<Material, object>();
    recorder.drawFormat = () => format;
    const drawToken = recorder.drawToken = jest.fn((m: Mesh) => tokens.get(m.material) ?? tokens.set(m.material, {}).get(m.material)!);
    const materialIndex = recorder.materialIndex = jest.fn(() => 0);
    const touchGeometry = recorder.touchGeometry = jest.fn();
    const recordDraw = recorder.recordDraw = jest.fn((): "drawn" => "drawn");
    const bundles = new StaticBundles();
    const meshes = [mesh(0), mesh(1)];
    const lists = new Map([["room", meshes]]);
    const frame = () => {
      for (const f of [drawToken, materialIndex, touchGeometry, recordDraw]) f.mockClear();
      const reassigned = bundles.sync(lists, recorder);
      const looked = [drawToken, materialIndex, touchGeometry].map((f) => f.mock.calls.length);
      bundles.record(recorder, ["fbg"]);
      return { reassigned, looked, recorded: recordDraw.mock.calls.length };
    };
    const quiet = { reassigned: false, looked: [0, 0, 0], recorded: 0 };
    frame(); frame();
    expect(frame()).toEqual(quiet);

    // Something outside the bundles changing is not looked at.
    const other = mesh(5);
    other.geometry.markDataChanged(); other.material.markDataChanged(); other.material.markStateChanged();
    expect(frame()).toEqual(quiet);

    // Data goes up again; the draws stand.
    meshes[1].material.markDataChanged();
    expect(frame()).toEqual({ reassigned: false, looked: [0, 2, 0], recorded: 0 });
    expect(frame()).toEqual(quiet);
    meshes[0].geometry.markDataChanged();
    expect(frame()).toEqual({ reassigned: false, looked: [2, 2, 2], recorded: 0 });

    // Another token re-records: state, textures, formats, or another material altogether.
    const retoken = (change: () => void) => { frame(); expect(frame()).toEqual(quiet); tokens.clear(); change(); expect(frame().recorded).toBe(2); };
    retoken(() => meshes[0].material.markStateChanged());
    retoken(() => { meshes[0].material.setTexture("map", null); });
    retoken(() => meshes[0].material.markTexturesChanged());
    retoken(() => { format = "b"; });
    retoken(() => { meshes[1].material = new Material(); });
    retoken(() => { meshes[1].topology = "triangle-strip"; });
    retoken(() => { meshes[1].geometry = mesh(0).geometry; });
    // The replacements are followed too.
    retoken(() => meshes[1].material.markStateChanged());

    meshes[0].markStaticChanged();
    expect(frame().reassigned).toBe(true);
    meshes.pop();
    expect(frame().reassigned).toBe(true);
  });

  it("keeps trying a mesh that can't be drawn", () => {
    const { recorder, mesh } = setup();
    let token: object | null = null;
    recorder.drawFormat = () => "a";
    recorder.drawToken = () => token;
    recorder.recordDraw = jest.fn((): "drawn" | "skipped" => (token ? "drawn" : "skipped"));
    const bundles = new StaticBundles();
    const lists = new Map([["room", [mesh(0)]]]);
    for (let i = 0; i < 3; i++) { bundles.sync(lists, recorder); bundles.record(recorder, []); }
    expect(recorder.recordDraw).toHaveBeenCalledTimes(1);
    token = {};
    bundles.sync(lists, recorder); bundles.record(recorder, []);
    expect(recorder.recordDraw).toHaveBeenCalledTimes(2);
  });

  it("culls whole groups by their bounds and honours the visible filter", () => {
    const { recorder, mesh } = setup();
    const bundles = new StaticBundles();
    bundles.sync(new Map([["near", [mesh(0)]], ["far", [mesh(1000)]]]), recorder);
    bundles.record(recorder, []);
    // A 60° camera at z = 10 looking down -z, 0.1..100.
    const top = 0.1 * Math.tan(Math.PI / 6);
    const projection = new Matrix4().makePerspective(-top, top, top, -top, 0.1, 100, WebGPUCoordinateSystem);
    const view = new Matrix4().makeTranslation(0, 0, -10);
    const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(projection, view), WebGPUCoordinateSystem);
    expect(bundles.visible(frustum)).toHaveLength(1);
    expect(bundles.visible(frustum, new Set(["far"]))).toHaveLength(0);
  });
});

describe("basic shader", () => {
  it("reflects only the enabled @location inputs, ignoring builtins", () => {
    const composer = createShaderComposer();
    const plain = reflectVertexInputs(composer.compose(shaderSources.basic, {}));
    expect(plain.map((i) => [i.name, i.location])).toEqual([["position", 0]]);
    const full = reflectVertexInputs(composer.compose(shaderSources.basic, { USE_NORMAL: true, USE_UV: true, USE_COLOR: true }));
    expect(full.map((i) => [i.name, i.location])).toEqual([["position", 0], ["normal", 1], ["uv", 2], ["color", 3]]);
  });

  it("cull and present shaders compose", () => {
    const composer = createShaderComposer();
    expect(composer.compose(shaderSources.cull)).toContain("fn cs_main");
    expect(composer.compose(shaderSources.present)).toContain("override EXPOSURE");
  });
});
