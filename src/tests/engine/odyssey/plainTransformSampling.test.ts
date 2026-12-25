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

describe('sampling plain position and orientation keys', () => {
  it('poses exactly as the controllers do, and flags the same moves', () => {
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
        expect(fast.model.posedThisFrame).toBe(slow.model.posedThisFrame);
        for (const [name, node] of fast.nodes) {
          const other = slow.nodes.get(name);
          expect([...node.position.toArray(), ...node.quaternion.toArray()]).toEqual([...other.position.toArray(), ...other.quaternion.toArray()]);
          expect(node.matrix.elements).toEqual(other.matrix.elements);
        }
      }
    }
    expect(posed).toBeGreaterThan(3000);
    called.mockClear();
    build(1, true).manager.update(0.3);
    expect(called).not.toHaveBeenCalled();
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
