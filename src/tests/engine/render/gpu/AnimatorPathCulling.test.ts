/**
 * @jest-environment node
 *
 * Room animators' out-of-view parts: a part is skipped only while the box
 * around its current key segment (bezier control points included, grown by
 * its meshes' reach) is outside the frustum, and only parts nothing else can
 * see are ever skipped.
 */
import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/render/odyssey", () => ({ OdysseyModel3D: class {}, OdysseyObject3D: class {} }));

import { Frustum, Matrix4, Sphere, Vector3 } from "@math";
import { Geometry, Group, Material, Mesh, Node } from "@gpu";
import { AnimatorPathCulling } from "@engine/render/gpu/AnimatorPathCulling";
import { OdysseyModelAnimationManager } from "@engine/odyssey/OdysseyModelAnimationManager";

const POSITION = 8, ORIENTATION = 20, SCALE = 36;

/** A frustum seeing x and y in [-10, 10] (z within ±50), looking down -z. */
function frustum(): Frustum {
  const m = new Matrix4().makeOrthographic(-10, 10, 10, -10, -50, 50);
  return new Frustum().setFromProjectionMatrix(m);
}

function shipMesh(radius = 1): Mesh {
  const geometry = new Geometry();
  geometry.boundingSphere = new Sphere(new Vector3(), radius);
  return new Mesh(geometry, new Material());
}

function key(time: number, x: number, extra: Record<string, unknown> = {}) {
  return { time, x, y: 0, z: 0, ...extra };
}

interface Part { target: Node & { controllers?: Map<number, unknown>; light?: unknown }; controllers: { type: number; data: unknown[] }[] }

/** A model with a static root and the given parts under it. */
function model(parts: Part[], root?: Part) {
  const model = new Group();
  const rootNode = root?.target ?? new Group();
  model.add(rootNode);
  for (const part of parts) if (!part.target.parent) rootNode.add(part.target);
  model.updateMatrixWorld(true);
  const all = root ? [root, ...parts] : parts;
  const bound = {
    animation: {} as never,
    controllerCount: 0,
    nodes: all.map((part, nodeIndex) => ({
      target: part.target as never,
      nodeIndex,
      controllers: part.controllers.map((controller, cursorIndex) => ({ controller: controller as never, cursorIndex, valid: true, kind: 0 as never, constant: controller.data.length === 1, statefulSample: false })),
    })),
  };
  return { model, bound };
}

/** A ship flying along x: 0 at t 0, 50 at t 1, 100 at t 2. */
function ship(keys = [key(0, 0), key(1, 50), key(2, 100)]): Part {
  const target = new Node() as Part["target"];
  target.add(shipMesh());
  return { target, controllers: [{ type: POSITION, data: keys }] };
}

describe("AnimatorPathCulling", () => {
  it("skips a part only while its current segment is out of view, hiding and showing it", () => {
    const part = ship();
    const { model: m, bound } = model([part]);
    const cull = new AnimatorPathCulling(m, bound as never);
    cull.prepare(frustum());
    expect(cull.skip(0, 0.5)).toBe(false); // x 0..50 reaches into view
    expect(part.target.visible).toBe(true);
    expect(cull.skip(0, 1.5)).toBe(true); // x 50..100
    expect(part.target.visible).toBe(false);
    expect(cull.skipped).toBe(1);
    expect(cull.skip(0, 0.2)).toBe(false); // loop came round
    expect(part.target.visible).toBe(true);
  });

  it("keeps the curve between bezier keys inside the box", () => {
    // The segment from x 50 to 100 bows back through x -5 on its control point.
    const part = ship([key(0, 50, { isBezier: true, a: { x: 50, y: 0, z: 0 }, b: { x: -55, y: 0, z: 0 }, c: { x: 50, y: 0, z: 0 } }), key(1, 100, { isBezier: true, a: { x: 100, y: 0, z: 0 }, b: { x: 0, y: 0, z: 0 }, c: { x: 0, y: 0, z: 0 } })]);
    const { model: m, bound } = model([part]);
    const cull = new AnimatorPathCulling(m, bound as never);
    cull.prepare(frustum());
    expect(cull.skip(0, 0.5)).toBe(false);
  });

  it("grows the box by the meshes' reach from the pivot", () => {
    const part = ship([key(0, 30), key(1, 40)]);
    part.target.children[0].removeFromParent();
    part.target.add(shipMesh(25)); // reaches back to x 5
    const { model: m, bound } = model([part]);
    const cull = new AnimatorPathCulling(m, bound as never);
    cull.prepare(frustum());
    expect(cull.skip(0, 0.5)).toBe(false);
  });

  it("skips nothing without a frustum, showing what it hid", () => {
    const part = ship();
    const { model: m, bound } = model([part]);
    const cull = new AnimatorPathCulling(m, bound as never);
    cull.prepare(frustum());
    cull.skip(0, 1.5);
    expect(part.target.visible).toBe(false);
    cull.prepare(null);
    expect(cull.skip(0, 1.5)).toBe(false);
    expect(part.target.visible).toBe(true);
  });

  it("leaves alone a part something else hid", () => {
    const part = ship();
    part.target.visible = false;
    const { model: m, bound } = model([part]);
    const cull = new AnimatorPathCulling(m, bound as never);
    cull.prepare(frustum());
    cull.skip(0, 1.5);
    cull.skip(0, 0.5);
    expect(part.target.visible).toBe(false);
  });

  it("treats a root held by single keys as still, so its parts can be skipped", () => {
    const rootTarget = new Group() as unknown as Part["target"];
    const root: Part = { target: rootTarget, controllers: [{ type: POSITION, data: [key(0, 0)] }, { type: ORIENTATION, data: [{ time: 0 }] }] };
    const part = ship();
    rootTarget.add(part.target);
    const { model: m, bound } = model([part], root);
    const cull = new AnimatorPathCulling(m, bound as never);
    expect(cull.cullableCount).toBe(1);
  });

  it("never skips parts something else may see or that move under a moving parent", () => {
    const lit = ship(); lit.target.light = {};
    const scaled = ship(); scaled.controllers.push({ type: SCALE, data: [{ time: 0 }, { time: 1 }] });
    const shadow = ship(); (shadow.target.children[0] as Mesh).castShadow = true;
    const carrier = ship();
    const rider = ship();
    carrier.target.add(rider.target);
    const { model: m, bound } = model([lit, scaled, shadow, carrier, rider]);
    const cull = new AnimatorPathCulling(m, bound as never);
    expect(cull.cullable).toBe(false);
  });
});

describe("OdysseyModelAnimationManager.poseSkip", () => {
  function manager(skip: (index: number, elapsed: number) => boolean) {
    const am = Object.create(OdysseyModelAnimationManager.prototype) as any;
    const bound = { nodes: [0, 1, 2].map((i) => ({ target: {}, nodeIndex: i, controllers: [{ cursorIndex: i, controller: {} }] })), controllerCount: 3 };
    am.model = { bonesInitialized: true, animateFrame: true };
    am._matrixBatchDepth = 1;
    am.getBoundAnimation = () => bound;
    am.updateAnimationEvents = () => {};
    const sampled: number[] = [];
    am.updateAnimationNodeBound = (node: { nodeIndex: number }) => { sampled.push(node.nodeIndex); };
    am.poseSkip = { bound, skip };
    return { am, bound, sampled };
  }

  it("samples only the nodes the skip lets through, at the state's time", () => {
    const seen: number[] = [];
    const { am, sampled } = manager((i, elapsed) => { seen.push(elapsed); return i === 1; });
    const state = { elapsed: 0.25, lastTime: 0.2, events: [], frameCursorArray: new Int32Array(3) } as any;
    am.updateAnimation({ length: 1 }, state, 0.01);
    expect(sampled).toEqual([0, 2]);
    expect(seen).toEqual([0.25, 0.25, 0.25]);
  });

  it("forgets a skipped node's cursors on a loop wrap", () => {
    const { am, bound } = manager((i) => i === 1);
    const cursors = new Int32Array([4, 4, 4]);
    const state = { elapsed: 0.05, lastTime: 0.9, events: [], frameCursorArray: cursors, boundAnimation: bound } as any;
    am.updateAnimation({ length: 1 }, state, 0.01);
    expect(state.frameCursorArray).toBe(cursors);
    expect(cursors[1]).toBe(-1);
    expect(cursors[0]).toBe(4); // sampled nodes keep theirs (the sampler searches them itself)
  });
});
