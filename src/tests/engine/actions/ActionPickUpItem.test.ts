/**
 * Picking an item up: walk up to it, reach down for it, then take it.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const party: unknown[] = [];
const noticed = jest.fn();
class Queued { params: any[] = []; constructor(public kind: string){} setParameter(i: number, _t: unknown, v: unknown){ this.params[i] = v; } }

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: { party },
    module: { addEvent: (e: unknown) => noticed(e), timeManager: { pauseDay: 0, pauseTime: 0 }, area: {} },
    GameEventFactory: { EventSignalEvent: class {
      setCaller(){} setObject(){} setDay(){} setTime(){}
    } },
    InventoryManager: { acquireItem: (i: unknown) => i },
    ActionFactory: {
      ActionMoveToPoint: class { constructor(){ return new Queued('move'); } },
      ActionPlayAnimation: class { constructor(){ return new Queued('anim'); } },
    },
  },
}));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));
jest.mock('@engine/module/guards/isItem', () => ({ isItem: (o: any) => !!o?.item }));

import { ActionPickUpItem } from '@engine/actions/ActionPickUpItem';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { SignalEventType } from '@core/enums/events/SignalEventType';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { Vector3 } from '@math';

function setUp(distance: number, walkable = true){
  const queue: Queued[] = [];
  const item: any = { item: true, placedInWorld: true, position: new Vector3(0, 0, 0) };
  const owner: any = {
    position: new Vector3(distance, 0, 0), isDead: () => false, setFacingObject: jest.fn(),
    area: { id: 9, isPointWalkable: () => walkable }, actionQueue: { addFront: (a: Queued) => queue.push(a) },
    addItem: jest.fn(),
  };
  const action = new ActionPickUpItem();
  (action as any).owner = owner;
  (action as any).getParameter = () => item;
  return { action, item, owner, queue };
}

beforeEach(() => { party.length = 0; noticed.mockReset(); });

describe('ActionPickUpItem', () => {
  it('runs to a spot a metre short of a distant item, and walks to a near one', () => {
    const far = setUp(5);
    expect(far.action.update(0)).toBe(ActionStatus.IN_PROGRESS);
    expect(far.queue[0].kind).toBe('move');
    expect([far.queue[0].params[0], far.queue[0].params[5]]).toEqual([1, 1]);
    const near = setUp(1.5);
    near.action.update(0);
    expect(near.queue[0].params[5]).toBe(0);
  });

  it('goes to the item itself when that spot cannot be stood on', () => {
    const { action, queue } = setUp(5, false);
    action.update(0);
    expect(queue[0].params[0]).toBe(0);
  });

  it('reaches down before a party member takes it, and the module hears of it', () => {
    const { action, owner, item, queue } = setUp(1);
    party.push(owner);
    expect(action.update(0)).toBe(ActionStatus.IN_PROGRESS);
    expect(queue[0].kind).toBe('anim');
    expect(queue[0].params).toEqual([ModuleCreatureAnimState.GET_LOW, 1, 1.5]);
    expect(noticed).not.toHaveBeenCalled();
    expect(action.update(0)).toBe(ActionStatus.COMPLETE);
    expect(noticed).toHaveBeenCalledTimes(1);
    expect(noticed).toHaveBeenCalledWith(expect.objectContaining({
      signalModule: true, eventType: SignalEventType.OnAcquireItem, objects: [item, owner],
    }));
  });

  it('gives up on an item someone else has taken', () => {
    const { action, item, queue } = setUp(5);
    item.placedInWorld = false;
    expect(action.update(0)).toBe(ActionStatus.FAILED);
    expect(queue).toHaveLength(0);
  });
});
