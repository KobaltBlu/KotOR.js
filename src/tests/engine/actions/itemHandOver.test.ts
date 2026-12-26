/**
 * @jest-environment node
 *
 * The module hears of every item a creature gains or loses. Its scripts run
 * after the hand-over, off the event queue, and that queue survives a save.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { ActionGiveItem } from '@engine/actions/ActionGiveItem';
import { ActionTakeItem } from '@engine/actions/ActionTakeItem';
import { notifyModuleItemAcquired, notifyModuleItemLost } from '@engine/actions/itemTransfer';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { EventSignalEvent } from '@engine/events/EventSignalEvent';
import { GameState } from '@engine/runtime/GameState';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { Vector3 } from '@math';

const G = GameState as any;
const G_O = GameObjectType.GameObject;
let mod: any, ran: any[], partyItems: any[];

const stock = new Map<number, any>();
let nextId = 100;
function thing(type: number, over: any = {}){
  const o: any = {
    id: nextId++, objectType: G_O | type, position: new Vector3(0, 0, 0), inventory: [] as any[],
    getCommadable: () => true, actionQueue: { list: [] as any[], add(a: any){ this.list.push(a); } }, moveToObject: jest.fn(),
    addItem(i: any){ this.inventory.push(i); return i; },
    removeItem(i: any){ this.inventory.splice(this.inventory.indexOf(i), 1); return i; },
    ...over,
  };
  stock.set(o.id, o);
  return o;
}
const creature = (over = {}) => thing(GameObjectType.Creature, over);
const box = (over = {}) => thing(GameObjectType.Placeable, over);
function item(tag: string, over: any = {}){
  let n = over.stack ?? 1;
  return thing(GameObjectType.Item, { tag, baseItemId: 1, baseItem: {}, getTag: () => tag, getName: () => tag, getStackSize: () => n, setStackSize: (v: number) => { n = v; }, ...over });
}
const drain = () => { for(const e of mod.eventQueue.splice(0)) e.execute(); };

beforeEach(() => {
  stock.clear(); ran = []; partyItems = [];
  const hook = (name: string) => ({ newInstance: () => ({ run: () => { ran.push([name, name === 'got' ? mod.lastItemAcquired.tag : mod.lastItemLost.tag]); } }) });
  const area = thing(GameObjectType.Area, { creatures: [], placeables: [], stores: [] });
  mod = {
    area, eventQueue: [] as any[], timeManager: { pauseDay: 3, pauseTime: 500 },
    addEvent(e: any){ this.eventQueue.push(e); },
    scripts: { [ScriptHook.ModuleOnPlayerAcquireItem]: hook('got'), [ScriptHook.ModuleOnUnAcquireItem]: hook('lost') },
  };
  G.module = mod;
  G.GameEventFactory = { EventSignalEvent };
  G.GameObjectManager = { GetObjectById: (id: number) => stock.get(id) };
  G.PartyManager = { party: [], Player: undefined, AddGold: jest.fn() };
  G.StatusSummaryManager = { AddItemReceived: jest.fn(), UpdateStatus: jest.fn() };
  G.UINotificationManager = undefined;
  G.InventoryManager = {
    inventory: partyItems,
    acquireItem: (i: any) => { partyItems.push(i); return i; },
    removeItem: (i: any) => { partyItems.splice(partyItems.indexOf(i), 1); return i; },
  };
  G.ActionFactory = { ActionGiveItem, ActionTakeItem };
});

describe('module item scripts', () => {
  it('run off the queue, with the new holder as "acquired from" and the item as "lost by"', () => {
    const knife = item('knife'), thug = creature();
    notifyModuleItemLost(knife, thug);
    notifyModuleItemAcquired(knife, thug);
    expect(ran).toEqual([]);
    drain();
    expect(ran).toEqual([['lost', 'knife'], ['got', 'knife']]);
    expect(mod.lastItemAcquiredFrom).toBe(thug);
    expect(mod.lastItemLostBy).toBe(knife);
  });

  it('do not run for a container', () => {
    notifyModuleItemLost(item('knife'), box());
    notifyModuleItemAcquired(item('knife'), box());
    expect(mod.eventQueue).toEqual([]);
  });

  it('still run when the game was saved in between', () => {
    const knife = item('knife'), thug = creature();
    notifyModuleItemAcquired(knife, thug);
    const saved = mod.eventQueue.splice(0)[0].export();
    expect(saved.getFieldByLabel('ObjectId').getValue()).toBe(0);
    const loaded = new EventSignalEvent();
    loaded.setObjectId(0);
    loaded.eventDataFromStruct(saved.getFieldByLabel('EventData').getChildStructs()[0]);
    loaded.execute();
    expect(ran).toEqual([['got', 'knife']]);
    expect(mod.lastItemAcquiredFrom).toBe(thug);
  });
});

describe('giving and taking', () => {
  const order = (action: any, owner: any, params: any[]) => {
    Object.assign(action, { owner, getParameter: (i: number) => params[i] });
    return action.update();
  };
  const command = (n: number, caller: any, ...args: any[]) => (NWScriptDefK1.Actions as any)[n].action.call({ caller }, args);

  it('takes from a box: gained, not lost', () => {
    const chest = box(), thug = creature(), knife = item('knife');
    chest.inventory.push(knife); mod.area.placeables.push(chest);
    expect(order(new ActionTakeItem(), thug, [knife, chest, 1])).toBe(ActionStatus.COMPLETE);
    drain();
    expect(thug.inventory).toEqual([knife]);
    expect(ran).toEqual([['got', 'knife']]);
  });

  it('takes nothing once the source no longer has it', () => {
    const chest = box(), thug = creature(), other = creature(), knife = item('knife');
    other.inventory.push(knife); mod.area.creatures.push(other);
    order(new ActionTakeItem(), thug, [knife, chest, 1]);
    expect(other.inventory).toEqual([knife]);
    expect(thug.inventory).toEqual([]);
  });

  it('only gives what the giver holds', () => {
    const thug = creature(), other = creature(), friend = creature(), knife = item('knife');
    other.inventory.push(knife); mod.area.creatures.push(other, thug);
    command(135, thug, knife, friend);
    expect(thug.actionQueue.list).toHaveLength(0);
    command(135, other, knife, friend);
    expect(other.actionQueue.list).toHaveLength(1);
  });

  it('lets a companion give what the party carries, and shows the status', () => {
    const leader = creature({ isPC: true }), mate = creature(), friend = creature(), knife = item('knife');
    G.PartyManager.party = [leader, mate]; G.PartyManager.Player = leader; partyItems.push(knife);
    command(135, mate, knife, friend);
    expect(mate.actionQueue.list[0].getParameter(3)).toBe(1);
  });

  it('walks over before taking, running from beyond 5 m', () => {
    const thug = creature(), near = box({ position: new Vector3(4, 0, 0) }), far = box({ position: new Vector3(6, 0, 0) });
    const knife = item('knife');
    command(136, thug, knife, near);
    command(136, thug, knife, far);
    expect(thug.moveToObject.mock.calls).toEqual([[near, false, 1], [far, true, 1]]);
    expect(thug.actionQueue.list).toHaveLength(2);
  });

  it('takes nothing it already holds', () => {
    const thug = creature(), knife = item('knife');
    thug.inventory.push(knife); mod.area.creatures.push(thug);
    command(136, thug, knife, box());
    expect(thug.moveToObject).not.toHaveBeenCalled();
    expect(thug.actionQueue.list).toHaveLength(0);
  });
});
