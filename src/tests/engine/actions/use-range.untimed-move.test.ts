/**
 * Walking into use range (open door, use object, …) is an untimed move, as in
 * the game: a timed move that cannot plan a path is placed on its goal, which
 * teleported T3-M4 past a locked door when the Main Hold door was clicked from
 * the garage (TSL 001EBO).
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';

class FakeMove {
  params: Record<number, unknown> = {};
  setParameter(i: number, _t: unknown, v: unknown){ this.params[i] = v; }
}

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { ActionFactory: { ActionMoveToPoint: FakeMove } },
}));
jest.mock('@engine/combat/attack-range', () => ({
  getCreaturePersonalSpace: () => 0.5,
  getPathPersonalSpace: () => 0.5,
}));
jest.mock('@engine/combat/nearest-action-point', () => ({ getNearestActionPoint: () => new Vector3() }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.isCreature }));
jest.mock('@engine/module/guards/isDoor', () => ({ isDoor: () => false }));
jest.mock('@engine/module/guards/isPlaceable', () => ({ isPlaceable: () => false }));
jest.mock('@engine/module/guards/isTrigger', () => ({ isTrigger: () => false }));

import { queueMoveIntoUseRange } from '@engine/actions/use-range';

function setup(){
  const queued: FakeMove[] = [];
  const owner = { position: new Vector3(0, 0, 0), area: { id: 1 }, actionQueue: { addFront: (a: FakeMove) => queued.push(a) } } as any;
  const target = { isCreature: true, id: 7, position: new Vector3(20, 0, 0), area: owner.area } as any;
  return { owner, target, queued };
}

describe('queueMoveIntoUseRange', () => {
  it('queues an untimed move to the use point', () => {
    const { owner, target, queued } = setup();
    expect(queueMoveIntoUseRange(owner, target)).toBe(true);
    expect(queued).toHaveLength(1);
    expect(queued[0].params[8]).toBe(0);
    expect(queued[0].params[4]).toBe(7);
  });

  it('still honours an explicit timeout', () => {
    const { owner, target, queued } = setup();
    queueMoveIntoUseRange(owner, target, -1, { timeout: 12 });
    expect(queued[0].params[8]).toBe(12);
  });
});
