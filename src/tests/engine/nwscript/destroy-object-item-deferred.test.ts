/**
 * DestroyObject on an item queues the destroy event instead of removing the
 * item at once. TSL's a_clear_inv walks the inventory with
 * GetFirst/NextItemInInventory and destroys as it goes; removing each item in
 * the middle of that walk skipped every other one.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { EventDestroyObject } from '@engine/events/EventDestroyObject';
import { GameObjectType } from '@core/enums/module/GameObjectType';

const G = GameState as any;
const saved = { module: G.module, factory: G.GameEventFactory };
const destroyObject = (NWScriptDefK1 as any).Actions[241];

function makeItem(): any {
  return { id: 0x100, objectType: GameObjectType.GameObject | GameObjectType.Item, destroyed: false, destroy: jest.fn() };
}

let queued: EventDestroyObject[];
beforeEach(() => {
  queued = [];
  G.GameEventFactory = { EventDestroyObject };
  G.module = {
    timeManager: { getFutureTimeFromSeconds: jest.fn((s: number) => ({ pauseDay: 1, pauseTime: 1000 + s * 1000 })) },
    addEvent: jest.fn((e: EventDestroyObject) => { queued.push(e); }),
  };
});
afterEach(() => {
  G.module = saved.module;
  G.GameEventFactory = saved.factory;
  jest.restoreAllMocks();
});

describe('DestroyObject on an item', () => {
  it('is DestroyObject', () => {
    expect(destroyObject.name).toBe('DestroyObject');
  });

  it('does not destroy the item during the script', () => {
    const item = makeItem();
    destroyObject.action.call({}, [item, 0, 0, 0]);
    expect(item.destroy).not.toHaveBeenCalled();
    expect(queued).toHaveLength(1);
    expect(queued[0].getObject()).toBe(item);
  });

  it('queues the event after fDelay', () => {
    destroyObject.action.call({}, [makeItem(), 2.5, 0, 0]);
    expect(G.module.timeManager.getFutureTimeFromSeconds).toHaveBeenCalledWith(2.5);
    expect(queued[0].time).toBe(3500);
  });

  it('a GetFirst/GetNext walk that destroys as it goes reaches every item', () => {
    const inventory = [makeItem(), makeItem(), makeItem(), makeItem()];
    inventory.forEach((item) => item.destroy.mockImplementation(() => {
      inventory.splice(inventory.indexOf(item), 1);
    }));
    for(let i = 0; i < inventory.length; i++){
      destroyObject.action.call({}, [inventory[i], 0, 0, 0]);
    }
    expect(queued).toHaveLength(4);
    queued.forEach((event) => event.execute());
    expect(inventory).toHaveLength(0);
  });
});

describe('EventDestroyObject.execute', () => {
  it('destroys its object once', () => {
    const item = makeItem();
    const event = new EventDestroyObject();
    event.setObject(item);
    event.execute();
    expect(item.destroy).toHaveBeenCalledTimes(1);
    item.destroyed = true;
    event.execute();
    expect(item.destroy).toHaveBeenCalledTimes(1);
  });
});
