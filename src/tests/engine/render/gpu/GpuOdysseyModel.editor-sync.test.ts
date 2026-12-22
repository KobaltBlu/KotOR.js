/**
 * @jest-environment node
 *
 * Editor live sync on native WebGPU models: edits to the source MDL move,
 * rebuild or replace the drawn model.
 */
import { describe, expect, it } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import { Node } from "@gpu";
import type { OdysseyModel, OdysseyModelChangeEvent } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { GpuOdysseyModel, GpuOdysseyNode } from "@engine/render/gpu/GpuOdysseyModel";
import { GpuOdysseyModelEditorSync } from "@engine/render/gpu/GpuOdysseyModelEditorSync";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

const textures = {
  load: async (): Promise<null> => null,
  loadLightmap: async (): Promise<null> => null,
  animate: (): void => undefined,
  bindLightmap: (): void => undefined,
} as unknown as GpuTextureCache;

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

/** root → plate (mesh) → cap (mesh), with a change-listener set like OdysseyModel's. */
function editableModel() {
  const cap = triangle("cap", 2);
  const plate = triangle("plate", 1, [cap]);
  const root = node("root", 0, {}, [plate]);
  const listeners = new Set<(event: OdysseyModelChangeEvent) => void>();
  const model = {
    rootNode: root, names: ["root", "plate", "cap"], animations: [] as unknown[],
    geometryHeader: { modelName: "plate" }, modelHeader: { superModelName: "NULL" },
    addChangeListener(listener: (event: OdysseyModelChangeEvent) => void) { listeners.add(listener); return () => listeners.delete(listener); },
    emit(kind: OdysseyModelChangeEvent["kind"], nodeUUID?: string) { listeners.forEach((l) => l({ kind, model: model as any, nodeUUID })); },
    listeners,
  };
  return { model, plate, cap };
}

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

describe("GpuOdysseyModelEditorSync", () => {
  it("moves a node to its edited transform", async () => {
    const { model, plate } = editableModel();
    const gpu = await GpuOdysseyModel.create(model as unknown as OdysseyModel, textures);
    const sync = new GpuOdysseyModelEditorSync(gpu);
    plate.position.set(3, 4, 5);
    model.emit("node.transform", plate.uuid);
    await flush();
    expect(gpu.nodes.get("plate")!.position.toArray()).toEqual([3, 4, 5]);
    sync.dispose();
    expect(model.listeners.size).toBe(0);
  });

  it("rebuilds a node's mesh after a geometry edit, keeping its children", async () => {
    const { model, plate } = editableModel();
    const gpu = await GpuOdysseyModel.create(model as unknown as OdysseyModel, textures);
    new GpuOdysseyModelEditorSync(gpu);
    const plateNode = gpu.nodes.get("plate")!;
    const before = plateNode.mesh!;
    plate.vertices = [0, 0, 0, 2, 0, 0, 0, 2, 0];
    model.emit("node.geometry", plate.uuid);
    model.emit("node.geometry", plate.uuid);
    await flush();
    const after = plateNode.mesh!;
    expect(after).toBeDefined();
    expect(after).not.toBe(before);
    expect(before.parent).toBeNull();
    expect(gpu.meshes).toContain(after);
    expect(gpu.meshes).not.toContain(before);
    expect(gpu.meshes).toHaveLength(2);
    expect(plateNode.children.filter((c) => c instanceof GpuOdysseyNode).map((c) => c.name)).toEqual(["cap"]);
  });

  it("rebuilds every node under a hierarchy edit", async () => {
    const { model, plate } = editableModel();
    const gpu = await GpuOdysseyModel.create(model as unknown as OdysseyModel, textures);
    new GpuOdysseyModelEditorSync(gpu);
    const meshes = [...gpu.meshes];
    model.emit("node.hierarchy", plate.uuid);
    await flush();
    expect(gpu.meshes).toHaveLength(2);
    for (const mesh of meshes) expect(gpu.meshes).not.toContain(mesh);
  });

  it("swaps in a full rebuild where the old model was and announces it", async () => {
    const { model } = editableModel();
    const gpu = await GpuOdysseyModel.create(model as unknown as OdysseyModel, textures);
    gpu.position.set(1, 2, 3);
    const parent = new Node();
    parent.add(gpu);
    const sync = new GpuOdysseyModelEditorSync(gpu);
    let announced: any;
    gpu.addEventListener("odysseyInstanceReplaced", (event) => { announced = event; });
    const rebuilt = await sync.rebuildFromSourceModel();
    expect(rebuilt).toBeInstanceOf(GpuOdysseyModel);
    expect(rebuilt!.parent).toBe(parent);
    expect(gpu.parent).toBeNull();
    expect(rebuilt!.position.toArray()).toEqual([1, 2, 3]);
    expect(announced.previous).toBe(gpu);
    expect(announced.next).toBe(rebuilt);
    expect(sync.model).toBe(rebuilt);
  });
});
