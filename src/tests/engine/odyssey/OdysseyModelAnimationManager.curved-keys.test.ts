/**
 * Curved position keys, sampled by the manager itself, against the position
 * controller they come from.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { Node } from '@gpu';
import { Quaternion, Vector3 } from '@math';
import { OdysseyModelControllerType } from '@core/enums/odyssey/OdysseyModelControllerType';
import { PositionController } from '@engine/odyssey/controllers/PositionController';
import { OdysseyModelAnimationManager } from '@engine/odyssey/OdysseyModelAnimationManager';

const curved = (time: number, a: number[], b: number[], c: number[], extra: object = {}) => ({
  time, x: a[0], y: a[1], z: a[2], isBezier: true,
  a: { x: a[0], y: a[1], z: a[2] }, b: { x: b[0], y: b[1], z: b[2] }, c: { x: c[0], y: c[1], z: c[2] }, ...extra,
});

const keys = () => [
  curved(0, [1, 2, 3], [0.4, -0.3, 0.1], [2.1, 0.7, -0.2]),
  curved(0.7, [4, 1, 3], [0.2, 0.9, 0.3], [-1.3, 0.4, 0.8]),
  curved(1.1, [2, 2, 2], [0, 0, 0], [0, 0, 0], { isLinearBezier: true }),
  curved(2.3, [5, -1, 0], [0.3, 0.3, 0.3], [1, 1, 1], { lastFrame: true }),
];

function build(data: any[], rest: boolean){
  const node = new Node() as any;
  node.name = 'ship';
  node.controllers = new Map(rest ? [[OdysseyModelControllerType.Position, { data: [{ time: 0, x: 10.1, y: -3.3, z: 0.7 }] }]] : []);
  node.controllerHelpers = {};
  const controller = new PositionController({ type: OdysseyModelControllerType.Position, frameCount: data.length, data } as any);
  const animation = {
    type: 'OdysseyModelAnimation', name: 'fly', length: 2.5, transition: 0, events: [],
    nodes: [{ name: 'ship', nodeNumber: 0, controllers: new Map([[OdysseyModelControllerType.Position, controller]]) }],
    _position: new Vector3(), _quaternion: new Quaternion(),
  } as any;
  const model = {
    bonesInitialized: true, animateFrame: true, wasOffscreen: false, playOutOfPlaceActive: false,
    animLoops: [animation], Scale: 1, nodes: new Map([['ship', node]]), nodesById: [node], skins: [], playEvent: jest.fn(),
  } as any;
  return { node, controller, animation, manager: new OdysseyModelAnimationManager(model) };
}

describe('curved position keys', () => {
  for(const rest of [true, false]){
    it(`lands where the controller puts it, ${rest ? 'from a rest position' : 'without one'}`, () => {
      const live = build(keys(), rest), plain = build(keys(), rest);
      const animate = jest.spyOn(PositionController.prototype, 'animate');
      const out = new Vector3(), data = plain.controller.data as any[];
      const update = live.node.updateMatrix = jest.fn(live.node.updateMatrix);
      // Twice round the loop, some frames standing still.
      for(let i = 0; i < 400; i++){
        const elapsed = (live.manager as any).animLoopStates[0]?.elapsed ?? 0;
        const before = live.node.position.clone();
        update.mockClear();
        live.manager.update(i % 9 === 0 ? 0 : 1 / 73);
        let k = 0;
        while(k + 1 < data.length && data[k + 1].time <= elapsed) k++;
        const past = k === data.length - 1;
        const last = data[past ? k - 1 : k], next = data[past ? k : k + 1];
        const fl = past ? 1 : (elapsed - last.time) / (next.time - last.time);
        plain.manager.modelNode = plain.node;
        plain.controller.samplePosition(plain.manager, plain.animation, last, next, fl, out);
        // The curve is kept with the rest position added in, which rounds the last digit differently.
        expect(live.node.position.distanceTo(out)).toBeLessThan(1e-12);
        expect(update).toHaveBeenCalledTimes(before.equals(live.node.position) ? 0 : 1);
      }
      expect(animate).not.toHaveBeenCalled();
      animate.mockRestore();
    });
  }
});
