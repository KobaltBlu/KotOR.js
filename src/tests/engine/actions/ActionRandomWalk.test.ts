/**
 * Wandering around the spot where the order was given.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

class FakeAction {
  params: number[] = [];
  constructor(public kind: string){}
  setParameter(i: number, _t: number, v: number){ this.params[i] = v; }
}

jest.mock('@engine/runtime/GameState', () => ({ GameState: { ActionFactory: {} } }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));
jest.mock('@engine/pathfinding/openWalkLocation', () => ({ computeHeightAtPoint: () => 2 }));
jest.mock('@engine/pathfinding/walkLineClear', () => ({ hasWalkLineClear: jest.fn(), WalkLineHitCode: { Fail: 0, Ok: 1, NonWalk: -1, DetailedBlock: -2, Creature: -3 } }));

import { Vector3 } from '@math';
import { ActionStatus } from '@core/enums';
import { AILevel } from '@core/enums/module/AILevel';
import { ActionRandomWalk } from '@engine/actions/ActionRandomWalk';
import { hasWalkLineClear } from '@engine/pathfinding/walkLineClear';
import { GameState } from '@engine/runtime/GameState';

const clear = hasWalkLineClear as unknown as jest.Mock<(...a: any[]) => { ok: boolean }>;

function wander(position: Vector3, home?: Vector3, aiLevel = AILevel.LOW){
  const queue: any[] = ['something queued behind'];
  (queue as any).clear = () => { queue.length = 0; };
  (queue as any).addFront = (a: any) => { queue.unshift(a); };
  const owner: any = { position, area: { id: 7 }, aiLevel, actionQueue: queue };
  const action = new ActionRandomWalk();
  action.owner = owner;
  if(home) action.setHome(home, 7);
  return { status: action.update(), queue };
}

describe('ActionRandomWalk', () => {
  beforeEach(() => {
    clear.mockReset().mockReturnValue({ ok: true });
    (GameState as any).ActionFactory = {
      ActionRandomWalk,
      ActionWait: class extends FakeAction { constructor(){ super('wait'); } },
      ActionMoveToPoint: class extends FakeAction { constructor(){ super('move'); } },
    };
  });

  it('walks somewhere near home, waits 3 seconds and goes again', () => {
    const { status, queue } = wander(new Vector3(103, 50, 2), new Vector3(100, 50, 2));
    expect(status).toBe(ActionStatus.COMPLETE);
    expect(queue).toHaveLength(3);
    const [move, wait, again] = queue;
    expect(move.kind).toBe('move');
    expect(Math.abs(move.params[0] - 100)).toBeLessThanOrEqual(7);
    expect(Math.abs(move.params[1] - 50)).toBeLessThanOrEqual(7);
    expect(move.params[2]).toBe(2);
    expect(move.params[5]).toBe(0);
    expect(wait.params[0]).toBe(3);
    expect(again).toBeInstanceOf(ActionRandomWalk);
    expect([again.getParameter(0), again.getParameter(1)]).toEqual([100, 50]);
  });

  it('stops short of whatever blocks the way', () => {
    const start = new Vector3(0, 0, 2);
    const random = jest.spyOn(Math, 'random').mockReturnValue(0.99);
    clear.mockImplementation((_a, _from, to: Vector3) => ({ ok: to.x < 4 }));
    const { queue } = wander(start, start);
    // 7 m is blocked, 5.25 m too, 3.94 m is not.
    expect(queue[0].params[0]).toBeCloseTo(7 * 0.75 * 0.75);
    random.mockRestore();
  });

  it('only waits when no way is clear', () => {
    clear.mockReturnValue({ ok: false });
    const { queue } = wander(new Vector3(), new Vector3());
    expect(queue).toHaveLength(2);
    expect(queue[0].kind).toBe('wait');
  });

  it('checks back in 15 seconds while nobody is around', () => {
    const { queue } = wander(new Vector3(), new Vector3(), AILevel.VERY_LOW);
    expect(queue).toHaveLength(2);
    expect(queue[0].params[0]).toBe(15);
  });
});
