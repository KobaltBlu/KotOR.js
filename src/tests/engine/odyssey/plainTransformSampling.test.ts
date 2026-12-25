import { Matrix4, Quaternion, Vector3 } from '@math';
import { AuroraAnimationFlag } from '@core/enums/animation/AuroraAnimationFlag';
import { OdysseyModelControllerType } from '@core/enums/odyssey/OdysseyModelControllerType';
import { OdysseyModelAnimationManager } from '@engine/odyssey/OdysseyModelAnimationManager';
import { OrientationController } from '@engine/odyssey/controllers/OrientationController';
import { PositionController } from '@engine/odyssey/controllers/PositionController';
import { Node } from '@gpu/scene/Node';
import { Skin } from '@gpu/scene/Skin';

/** A small seeded generator, so a failure repeats. */
function random(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

const unit = (next: () => number) => new Quaternion(next() - 0.5, next() - 0.5, next() - 0.5, next() - 0.5).normalize();

function keys(next: () => number, count: number, quaternion: boolean) {
  const out: any[] = [];
  for (let i = 0; i < count; i++) {
    const time = i * 0.2;
    if (!quaternion) out.push({ time, x: next() * 4 - 2, y: next() * 4 - 2, z: next() * 4 - 2 });
    else {
      // Now and then a repeat, a near repeat and the identity: each has its own rule.
      const kind = next();
      const q = kind < 0.2 && i ? out[i - 1] : kind < 0.3 ? new Quaternion() : unit(next);
      const nudge = kind < 0.1 ? 1e-3 : 0;
      out.push({ time, x: q.x + nudge, y: q.y, z: q.z, w: q.w });
    }
  }
  return out;
}

/** A one-clip model; `stock` false wraps each controller so the manager must call it. */
function build(seed: number, stock: boolean) {
  const next = random(seed);
  const nodes = new Map<string, any>();
  const animNodes: any[] = [];
  for (let n = 0; n < 12; n++) {
    const node = new Node() as any;
    node.name = `bone${n}`;
    node.controllers = new Map();
    node.controllerHelpers = {};
    if (next() < 0.7) node.controllers.set(OdysseyModelControllerType.Position, { data: keys(next, 1, false) });
    if (next() < 0.7) node.controllers.set(OdysseyModelControllerType.Orientation, { data: keys(next, 1, true) });
    nodes.set(node.name, node);
    const controllers = new Map<number, any>();
    const add = (type: number, Controller: any, quaternion: boolean) => {
      const count = next() < 0.3 ? 1 : 6;
      const controller = new Controller({ type, frameCount: count, data: keys(next, count, quaternion) });
      if (!stock) {
        const { animate, setFrame } = controller;
        controller.animate = function (...args: any[]) { return animate.apply(this, args); };
        controller.setFrame = function (...args: any[]) { return setFrame.apply(this, args); };
      }
      controllers.set(type, controller);
    };
    if (next() < 0.8) add(OdysseyModelControllerType.Position, PositionController, false);
    if (next() < 0.9) add(OdysseyModelControllerType.Orientation, OrientationController, true);
    animNodes.push({ name: node.name, nodeNumber: -1, nodeType: 1, controllers });
  }
  const model: any = {
    nodes, nodesById: [], animLoops: [], bonesInitialized: true, animateFrame: true, wasOffscreen: false,
    playOutOfPlaceActive: false, posedThisFrame: false, Scale: 1, playEvent: () => {},
  };
  const manager = new OdysseyModelAnimationManager(model);
  const clip: any = { type: 'OdysseyModelAnimation', name: 'clip', length: 1.1, transition: 0, events: [], nodes: animNodes, _position: new Vector3(), _quaternion: new Quaternion() };
  if (!manager.playAnimation(clip, AuroraAnimationFlag.LOOPING)) throw new Error('the clip did not start');
  return { model, manager, nodes, bound: manager.boundAnimation(clip) };
}

/** Equal but for rounding: a turn held between equal keys is not blended with itself. */
function expectSamePose(fast: Map<string, any>, slow: Map<string, any>): void {
  const all = (node: any) => [...node.position.toArray(), ...node.quaternion.toArray(), ...node.matrix.elements] as number[];
  for (const [name, node] of fast) {
    const a = all(node), b = all(slow.get(name));
    let worst = 0;
    for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
    if (!(worst < 1e-12)) throw new Error(`${name} is ${worst} off`);
  }
}

describe('sampling plain position and orientation keys', () => {
  it('poses as the controllers do, and flags no move they did not make', () => {
    let posed = 0;
    const called = jest.spyOn(PositionController.prototype, 'animate');
    for (let seed = 1; seed <= 40; seed++) {
      const fast = build(seed, true);
      const slow = build(seed, false);
      expect(fast.bound.nodes.every((n) => n.plainTransform)).toBe(true);
      expect(slow.bound.nodes.some((n) => !n.plainTransform)).toBe(true);
      for (let frame = 0; frame < 90; frame++) {
        for (const { model, manager } of [fast, slow]) {
          model.posedThisFrame = false;
          manager.update(1 / 60);
        }
        if (fast.model.posedThisFrame) posed++;
        if (fast.model.posedThisFrame) expect(slow.model.posedThisFrame).toBe(true);
        expectSamePose(fast.nodes, slow.nodes);
      }
    }
    expect(posed).toBeGreaterThan(3000);
    called.mockClear();
    build(1, true).manager.update(0.3);
    expect(called).not.toHaveBeenCalled();
  });
});

describe('the keys kept between samples', () => {
  afterEach(() => { OdysseyModelAnimationManager.keysMayChange = false; });

  it('follow seeks either way, changes of speed and reverse play', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const fast = build(seed, true), slow = build(seed, false), next = random(seed + 500);
      for (let frame = 0; frame < 120; frame++) {
        const kind = next(), to = next() * 1.1, speed = [1, 0, 2.5, -1][Math.floor(next() * 4)], step = next() * 0.09;
        for (const { manager } of [fast, slow]) {
          const state = manager.currentAnimationState;
          if (kind < 0.15) state.elapsed = to;
          else if (kind < 0.25) (state as any).speed = speed;
          manager.update(step);
        }
        expectSamePose(fast.nodes, slow.nodes);
      }
    }
  });

  it('fade a clip in, out and over another as the controllers do', () => {
    let faded = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const fast = build(seed, true), slow = build(seed, false);
      const others = [fast, slow].map(({ manager, bound }, i) => {
        const source = build(seed + 40, i === 0).bound.animation as any;
        expect(manager.currentAnimation).toBe(bound.animation);
        return { ...source, name: 'other', transition: 0.4 };
      });
      for (let frame = 0; frame < 60; frame++) {
        [fast, slow].forEach(({ manager }, i) => {
          if (frame === 10) manager.playAnimation(others[i], AuroraAnimationFlag.LOOPING);
          manager.update(1 / 60);
        });
        if (fast.manager.runs.some((run) => run.weight > 0 && run.weight < 1)) faded++;
        expectSamePose(fast.nodes, slow.nodes);
      }
    }
    expect(faded).toBeGreaterThan(100);
  });

  it('leave a fading bone with curved keys, or an emitter, to the controllers', () => {
    const { model, manager, bound } = build(6, true);
    const animation = bound.animation as any;
    expect(bound.nodes.every((node) => node.plainBlend)).toBe(true);
    const curved = animation.nodes.findIndex((node: any) => node.controllers.get(OdysseyModelControllerType.Position)?.frameCount > 1);
    animation.nodes[curved].controllers.get(OdysseyModelControllerType.Position).data[2].isBezier = true;
    const emitting = (curved + 1) % animation.nodes.length;
    model.nodes.get(`bone${emitting}`).emitter = {};
    manager.invalidateBoundAnimations();
    manager.boundAnimation(animation).nodes.forEach((node, i) => expect(node.plainBlend).toBe(i !== curved && i !== emitting));
  });

  it('put back a bone something else turned', () => {
    const { manager, nodes } = build(3, true);
    manager.update(0.05);
    manager.currentAnimationState.speed = 0;
    manager.update(0.05);
    const before = [...nodes.values()].map((node) => node.quaternion.toArray());
    const keyed = manager.boundAnimation(manager.currentAnimation).nodes.filter((n) => n.controllers.some((bc) => bc.controller.type === OdysseyModelControllerType.Orientation)).map((n) => n.target);
    expect(keyed.length).toBeGreaterThan(0);
    for (const node of keyed as any[]) node.quaternion.set(0.5, 0.5, 0.5, 0.5);
    manager.update(0.05);
    [...nodes.values()].forEach((node, i) => expect(node.quaternion.toArray()).toEqual(before[i]));
  });

  it('move nothing for a bone keyed to one turn, once it is there', () => {
    const { model, manager, bound } = build(5, true);
    const turn = unit(random(77));
    for (const node of bound.nodes) for (const { controller } of node.controllers) for (const key of controller.data as any[]) {
      if (controller.type === OdysseyModelControllerType.Orientation) Object.assign(key, { x: turn.x, y: turn.y, z: turn.z, w: turn.w });
      else Object.assign(key, { x: 1, y: 2, z: 3 });
    }
    manager.update(1 / 60);
    for (let frame = 0; frame < 60; frame++) {
      model.posedThisFrame = false;
      manager.update(1 / 60);
      expect(model.posedThisFrame).toBe(false);
    }
  });

  it('are not used while an editor may change the keys', () => {
    const { manager, bound } = build(4, true);
    manager.currentAnimationState.speed = 0;
    const edit = (x: number) => { for (const node of bound.nodes) for (const { controller } of node.controllers) if (controller.type === OdysseyModelControllerType.Position) for (const key of controller.data as any[]) key.x = x; };
    const at = () => bound.nodes.filter((n) => n.controllers.some((bc) => bc.controller.type === OdysseyModelControllerType.Position)).map((n: any) => n.target.position.x - (n.target.controllers.get(OdysseyModelControllerType.Position)?.data[0].x ?? 0));
    OdysseyModelAnimationManager.keysMayChange = true;
    for (const x of [5, 9]) {
      edit(x);
      manager.update(1 / 60);
      expect(at().length).toBeGreaterThan(0);
      for (const got of at()) expect(got).toBeCloseTo(x, 9);
    }
  });
});

describe('transform products', () => {
  const next = random(9);
  const transform = () => new Matrix4().compose(new Vector3(next() * 9, next() * 9, next() * 9), unit(next), new Vector3(1 + next(), 1 + next(), 1 + next()));

  it('match the full matrix product', () => {
    for (let i = 0; i < 50; i++) {
      const a = transform(), b = transform();
      expect(new Matrix4().multiplyTransforms(a, b).elements).toEqual(new Matrix4().multiplyMatrices(a, b).elements);
    }
    const projection = new Matrix4().makePerspective(-1, 1, 1, -1, 0.1, 100);
    const b = transform();
    expect(new Matrix4().multiplyTransforms(projection, b).elements).toEqual(new Matrix4().multiplyMatrices(projection, b).elements);
  });

  it('may write over either side', () => {
    const a = transform(), b = transform();
    const expected = new Matrix4().multiplyMatrices(a, b).elements;
    expect(a.clone().multiplyTransforms(a.clone(), b).elements).toEqual(expected);
    const left = a.clone();
    expect(left.multiplyTransforms(left, b).elements).toEqual(expected);
    const right = b.clone();
    expect(right.multiplyTransforms(a, right).elements).toEqual(expected);
  });

  it('give a skin the palette the matrices would', () => {
    const skin = new Skin(3);
    const direct = new Skin(3);
    for (let i = 0; i < 3; i++) {
      const toSkin = transform().invert(), bone = transform(), inverse = transform();
      const product = new Matrix4().multiplyMatrices(toSkin, bone).multiply(inverse);
      const e = product.elements;
      skin.setBone(i, e);
      expect(direct.setBoneProduct(i, toSkin.elements, bone.elements, inverse.elements)).toBeCloseTo(e[12] ** 2 + e[13] ** 2 + e[14] ** 2, 6);
    }
    direct.palette.forEach((value, i) => expect(value).toBeCloseTo(skin.palette[i], 4));
  });
});
