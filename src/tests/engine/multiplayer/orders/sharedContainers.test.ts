import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { encodeOrder, makeOrder, OrderKind } from '@engine/multiplayer/orders/Order';
import { GuestOrders } from '@engine/multiplayer/orders/GuestOrders';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { GameState } from '@engine/runtime/GameState';

jest.mock('@engine/multiplayer/orders/runOrder', () => ({ runOrder: () => {} }));
jest.mock('@engine/multiplayer/orders/raiseLevel', () => ({ raiseLevel: () => {} }));
jest.mock('@engine/multiplayer/orders/upgradeItem', () => ({ upgradeItem: () => {} }));
jest.mock('@engine/multiplayer/orders/craftItem', () => ({ craftItem: () => {}, breakDownItem: () => {}, CraftKind: {} }));
jest.mock('@engine/managers/LevelUpManager', () => ({ LevelUpManager: {} }));
jest.mock('@engine/items/storeTrade', () => ({ buyFromStore: () => {}, sellToStore: () => {}, StoreBuySellFlag: {} }));
jest.mock('@engine/multiplayer/shared/sharedTopics', () => ({ shareItem: (item: any) => ({ id: item.id, stack: item.getStackSize(), data: new Uint8Array() }) }));

const thing = (id: number): any => ({ id, getStackSize: () => 1 });
const at = { distanceTo: () => 1 };
const [anna, ben]: any[] = [{ id: 1, name: 'Anna' }, { id: 2, name: 'Ben' }];
const area = {};

let box: any;
let bags: Record<number, any[]>;
let own: Record<number, any[]>;
let hostBag: any[];
let sent: { guest: number; open: boolean; items: number[] }[];
let orders: GuestOrders;

const seenBy = (guest: any) => sent.filter((s) => s.guest === guest.id).at(-1);
const run = (guest: any, kind: OrderKind, fields = {}) => orders.run(guest, kind, encodeOrder(makeOrder(kind, fields)));

beforeEach(() => {
  sent = [];
  bags = { 1: [], 2: [] };
  own = {};
  hostBag = [];
  box = {
    id: 9, objectType: GameObjectType.Placeable, area, position: at, destroyed: false, inventory: [thing(21), thing(22), thing(23)],
    close: jest.fn(), itemsTaken: jest.fn(), signalInventoryDisturbed: jest.fn(),
  };
  const manager: any = { inventory: hostBag, acquireItems: (items: any[]) => { while(items.length) manager.inventory.push(items.pop()); } };
  (GameState as any).InventoryManager = manager;
  (GameState as any).MenuManager = { MenuContainer: { bVisible: false } };
  (GameState as any).module = { area };
  orders = new GuestOrders({ of: () => 0 } as any, {
    creatureOf: (id) => ({ id: 100 + id, position: at }) as any,
    resend: () => {}, talk: () => {}, askToSave: () => {}, give: () => {}, known: () => new Map(),
    bagOf: (id) => bags[id], ownContents: (id) => own[id],
    share: (guest, kind, data) => {
      const body = decodeShared(SharedEvent.Container, data);
      expect(kind).toBe(SharedEvent.Container);
      sent.push({ guest: guest.id, open: body.open, items: body.items.map((i: any) => i.id) });
    },
  });
});

describe('a container two guests look into', () => {
  beforeEach(() => {
    orders.openContainer(anna, box);
    orders.openContainer(ben, box);
  });

  it('gives one thing at a time to whoever is first, and shows the others that it went', () => {
    expect(run(anna, OrderKind.TakeItem, { item: 22 })).toBeUndefined();
    orders.refreshContainers([anna, ben]);
    expect(bags[1].map((i) => i.id)).toEqual([22]);
    expect([seenBy(anna)?.items, seenBy(ben)?.items]).toEqual([[21, 23], [21, 23]]);
    expect(run(ben, OrderKind.TakeItem, { item: 22 })).toBe('That is already gone');
    expect(bags[2]).toEqual([]);
    expect(hostBag).toEqual([]);
  });

  it('is not described again while nothing changes', () => {
    const before = sent.length;
    orders.refreshContainers([anna, ben]);
    expect(sent.length).toBe(before);
  });

  it('tells scripts who took something', () => {
    run(ben, OrderKind.TakeItem, { item: 21 });
    expect(box.itemsTaken).toHaveBeenCalledWith([expect.objectContaining({ id: 21 })], expect.objectContaining({ id: 102 }));
  });

  it('shuts when the last one is done with it', () => {
    run(anna, OrderKind.TakeAll);
    expect(box.close).not.toHaveBeenCalled();
    run(ben, OrderKind.CloseContainer);
    expect(box.close).toHaveBeenCalledTimes(1);
  });

  it('stays open while the host looks into it, or shuts when a guest is gone', () => {
    orders.forget(ben.id);
    expect(orders.isInUse(box)).toBe(true);
    (GameState as any).MenuManager.MenuContainer = { bVisible: true, container: box };
    run(anna, OrderKind.CloseContainer);
    expect(box.close).not.toHaveBeenCalled();
    expect(orders.isInUse(box)).toBe(false);
  });

  it('closes for everyone when it is gone', () => {
    box.destroyed = true;
    orders.refreshContainers([anna, ben]);
    expect([seenBy(anna)?.open, seenBy(ben)?.open]).toEqual([false, false]);
  });
});

describe('a container with something of each player\'s own', () => {
  it('leaves what the others find in it alone', () => {
    own[1] = [thing(31)];
    orders.openContainer(anna, box);
    expect(seenBy(anna)?.items).toEqual([31]);
    run(anna, OrderKind.TakeAll);
    expect(bags[1].map((i) => i.id)).toEqual([31]);
    expect(own[1]).toEqual([]);
    expect(box.inventory.length).toBe(3);
    expect(box.itemsTaken).not.toHaveBeenCalled();
  });
});
