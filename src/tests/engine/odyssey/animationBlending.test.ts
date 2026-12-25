/**
 * Blending one clip into the next, clips played backwards, body scale, and
 * curved keys.
 * @jest-environment node
 */
import { describe, expect, jest, test } from "@jest/globals";
import { Node } from "@gpu";
import { Quaternion, Vector3 } from "@math";
import { AuroraAnimationFlag } from "@core/enums/animation/AuroraAnimationFlag";
import { OdysseyModelControllerType as Type } from "@core/enums/odyssey/OdysseyModelControllerType";
import type { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import { blendRemaining } from "@engine/odyssey/AnimRun";
import { OdysseyModelAnimationManager } from "@engine/odyssey/OdysseyModelAnimationManager";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import { sampleKeyPair } from "@engine/odyssey/binary/sampleBezierKeys";
import { AlphaController } from "@engine/odyssey/controllers/AlphaController";
import { PositionController } from "@engine/odyssey/controllers/PositionController";
import { ScaleController } from "@engine/odyssey/controllers/ScaleController";

type Key = Partial<IOdysseyControllerFrameGeneric>;

function controller(Class: new (raw: never) => any, type: Type, keys: Key[]) {
  const c = new Class({ type, frameCount: keys.length, columnCount: 1 } as never);
  c.type = type;
  c.frameCount = keys.length;
  c.data = keys;
  return c;
}

const x = (value: number, time = 0): Key => ({ time, x: value, y: 0, z: 0 });
const v = (value: number, time = 0): Key => ({ time, value });

function clip(name: string, tracks: [Type, any][], more: Partial<OdysseyModelAnimation> = {}): OdysseyModelAnimation {
  return {
    type: "OdysseyModelAnimation", name, length: 1, transition: 0.25, events: [], positionScale: 1,
    nodes: [{ name: "part", nodeNumber: 0, nodeType: 0x21, controllers: new Map(tracks) }],
    _position: new Vector3(), _quaternion: new Quaternion(), ...more,
  } as unknown as OdysseyModelAnimation;
}

function rig(more: Record<string, unknown> = {}) {
  const node = new Node() as any;
  node.name = "part";
  node.nodeType = 0x21;
  node.controllers = new Map();
  node.controllerHelpers = {};
  const alphas: number[] = [];
  node.animatedMaterial = { setOpacity: (a: number) => alphas.push(a), setSelfIllumColor() {}, opacity: 1 };
  const model = {
    bonesInitialized: true, animateFrame: true, animLoops: [], Scale: 1,
    nodes: new Map([["part", node]]), nodesById: [node], skins: [], playEvent: jest.fn(), ...more,
  } as any;
  return { node, model, alphas, manager: new OdysseyModelAnimationManager(model) };
}

const pos = (keys: Key[]): [Type, any] => [Type.Position, controller(PositionController as never, Type.Position, keys)];
const scale = (keys: Key[]): [Type, any] => [Type.Scale, controller(ScaleController as never, Type.Scale, keys)];
const LOOP = AuroraAnimationFlag.LOOPING;

describe("blending into a new clip", () => {
  test("mixes into the pose the model has, over and over, so most of the change comes early", () => {
    const { node, manager } = rig();
    node.position.x = 10;
    manager.playAnimation(clip("walk", [pos([x(0)])]), LOOP, { loop: true });
    const steps = 0.25 * 60;
    let expected = 10;
    for (let k = 1; k <= 7; k++) {
      manager.update(1 / 60);
      expected *= 1 - k / steps;
      expect(node.position.x).toBeCloseTo(expected, 4);
    }
    expect(node.position.x).toBeLessThan(3); // a straight fade would still be past 5
  });

  test("takes equally long at any frame rate", () => {
    const at = (fps: number) => {
      const { node, manager } = rig();
      node.position.x = 10;
      manager.playAnimation(clip("walk", [pos([x(0)])]), LOOP, { loop: true });
      for (let i = 0; i < fps / 10; i++) manager.update(1 / fps);
      return node.position.x;
    };
    expect(at(30)).toBeCloseTo(at(60), 4);
    expect(at(120)).toBeCloseTo(at(60), 4);
    expect(at(240)).toBeCloseTo(at(60), 4);
  });

  test("a skipped pose is made up for by the next one", () => {
    const run = (skip: boolean) => {
      const { node, model, manager } = rig();
      node.position.x = 10;
      manager.playAnimation(clip("walk", [pos([x(0)])]), LOOP, { loop: true });
      for (let i = 0; i < 6; i++) {
        model.animateFrame = !skip || i === 5;
        manager.update(1 / 60);
      }
      return node.position.x;
    };
    expect(run(true)).toBeCloseTo(run(false), 4);
  });

  test("ends exactly at the transition time", () => {
    expect(blendRemaining(0.5, 1, 0.25)).toBe(0);
    expect(blendRemaining(0, 0, 0.25)).toBe(1);
    expect(blendRemaining(0, 0.5, 0)).toBe(0);
  });

  test("an overlay over a settled clip shows by its weight", () => {
    const { node, manager } = rig();
    manager.playAnimation(clip("walk", [pos([x(0)])], { transition: 0 }), LOOP, { loop: true });
    manager.playOverlayAnimation(clip("wave", [pos([x(10)])]), AuroraAnimationFlag.OVERLAY_SLOT | LOOP);
    for (let i = 0; i < 6; i++) manager.update(1 / 60);
    expect(node.position.x).toBeCloseTo(10 * 0.1 / 0.25, 3);
  });

  test("sizes and see-through values blend as well", () => {
    const { node, alphas, manager } = rig();
    const alpha = (value: number): [Type, any] => [Type.Alpha, controller(AlphaController as never, Type.Alpha, [v(value)])];
    manager.playAnimation(clip("on", [scale([v(1)]), alpha(1)], { transition: 0 }), LOOP, { loop: true });
    manager.update(1 / 60);
    manager.playAnimation(clip("off", [scale([v(2)]), alpha(0)]), LOOP, { loop: true });
    manager.update(1 / 60);
    const left = 1 - 1 / 15;
    expect(node.scale.x).toBeCloseTo(2 - left, 4);
    expect(alphas.at(-1)).toBeCloseTo(left, 4);
  });
});

describe("size keys", () => {
  test("grow evenly from one key to the next", () => {
    const { node, manager } = rig();
    manager.playAnimation(clip("up", [scale([v(0), v(1, 1)])], { transition: 0 }), AuroraAnimationFlag.FIRE_FORGET);
    for (let i = 1; i <= 8; i++) {
      manager.update(0.1);
      expect(node.scale.x).toBeCloseTo(i / 10, 4);
    }
  });
});

describe("a clip borrowed from another body", () => {
  test("moves a part by the size of the body playing it, from the part's own rest place", () => {
    const { node, manager } = rig({ positionScaleFor: () => 0.5 });
    node.controllers.set(Type.Position, { data: [x(3)] });
    manager.playAnimation(clip("walk", [pos([x(4)])], { transition: 0 }), LOOP, { loop: true });
    manager.update(0.1);
    expect(node.position.x).toBeCloseTo(5, 5);
  });
});

describe("a clip played backwards", () => {
  const events = [{ name: "a", length: 0.2 }, { name: "b", length: 0.6 }, { name: "end", length: 1 }];

  test("runs its events in reverse, then holds its first frame and fades", () => {
    const { model, manager } = rig();
    const run = manager.playAnimation(
      clip("back", [], { events } as never), AuroraAnimationFlag.FIRE_FORGET,
      { loop: false, speed: -1, elapsed: 1, lastTime: 1 },
    )!;
    for (let i = 0; i < 4; i++) manager.update(0.25);
    manager.update(0.01);
    expect(model.playEvent.mock.calls.map((c: unknown[]) => c[0])).toEqual(["end", "b", "a"]);
    expect(run.state.elapsed).toBe(0);
    expect(run.fadingOut).toBe(true);
    expect(run.done).toBe(false);
  });

  test("a loop fires each event once a round", () => {
    const { model, manager } = rig();
    manager.playAnimation(clip("back", [], { events } as never), LOOP, { loop: true, speed: -1, elapsed: 1, lastTime: 1 });
    for (let i = 0; i < 21; i++) manager.update(0.1);
    const count = (name: string) => model.playEvent.mock.calls.filter((c: unknown[]) => c[0] === name).length;
    expect(count("b")).toBe(2);
    expect(count("a")).toBe(2);
  });
});

describe("curved keys", () => {
  const key = (at: number, arrive: number, leave: number, time: number): IOdysseyControllerFrameGeneric => ({
    ...x(at, time), isBezier: true, a: { x: at, y: 0, z: 0 }, b: { x: arrive, y: 0, z: 0 }, c: { x: leave, y: 0, z: 0 },
  } as IOdysseyControllerFrameGeneric);

  test("pass through both keys, shaped by the handles between them", () => {
    const a = key(0, 99, 4, 0), b = key(10, -1, 99, 1);
    expect(sampleKeyPair(a, b, 0, new Vector3()).x).toBe(0);
    expect(sampleKeyPair(a, b, 1, new Vector3()).x).toBe(10);
    // Cubic through 0, 4, 9, 10 at the middle.
    expect(sampleKeyPair(a, b, 0.5, new Vector3()).x).toBeCloseTo((0 + 3 * 4 + 3 * 9 + 10) / 8, 6);
  });

  test("plain keys join with a straight line", () => {
    expect(sampleKeyPair(x(2) as never, x(4) as never, 0.25, new Vector3()).x).toBe(2.5);
  });
});
