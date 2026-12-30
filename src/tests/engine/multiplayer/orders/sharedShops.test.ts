import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { RemoteScreen } from '@engine/multiplayer/multiplayerRole';
import { encodeOrder, makeOrder, OrderKind } from '@engine/multiplayer/orders/Order';
import { GuestOrders } from '@engine/multiplayer/orders/GuestOrders';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { GameState } from '@engine/runtime/GameState';

jest.mock('@engine/multiplayer/orders/runOrder', () => ({ runOrder: () => {} }));
jest.mock('@engine/multiplayer/orders/raiseLevel', () => ({ raiseLevel: () => {} }));
jest.mock('@engine/multiplayer/orders/upgradeItem', () => ({ upgradeItem: () => {} }));
jest.mock('@engine/multiplayer/orders/craftItem', () => ({ craftItem: () => {}, breakDownItem: () => {}, CraftKind: {} }));
jest.mock('@engine/managers/LevelUpManager', () => ({ LevelUpManager: {} }));
jest.mock('@engine/multiplayer/shared/sharedTopics', () => ({ shareItem: (item: any) => ({ id: item.id, stack: item.getStackSize(), data: new Uint8Array() }) }));

const thing = (id: number, stack = 1): any => ({
  id, stack, template: { id }, getStackSize(){ return this.stack; }, setStackSize(n: number){ this.stack = n; }, getGoldPieceValue: () => 10, isInfinite: () => id === 23, clone: () => thing(id + 100),
});
const [anna, ben]: any[] = [{ id: 1 }, { id: 2 }];
const bags: Record<number, any[]> = {};
let purses: Record<number, { items: any[]; credits: number }>;

let store: any;
let sent: { guest: number; open: boolean; stock: string[] }[];
let endless: number[];
let orders: GuestOrders;
const run = (guest: any, kind: OrderKind, item: number) => orders.run(guest, kind, encodeOrder(makeOrder(kind, { item })));

beforeEach(() => {
  sent = [];
  bags[1] = [];
  bags[2] = [];
  purses = { 1: { items: bags[1], credits: 25 }, 2: { items: bags[2], credits: 10 } };
  store = { id: 9, markUp: 100, markDown: 50, buySellFlag: 3, inventory: [thing(21, 2), thing(22)], getInventory: () => store.inventory,
    removeItem: (item: any) => {
      if(--item.stack <= 0) store.inventory.splice(store.inventory.indexOf(item), 1);
      return thing(item.id + 100);
    },
  };
  const manager: any = { inventory: [], acquireItem: (item: any) => { manager.inventory.push(item); } };
  (GameState as any).InventoryManager = manager;
  (GameState as any).CutsceneManager = { active: false };
  (GameState as any).GameObjectManager = { GetClientObjectById: () => store };
  (GameState as any).PartyManager = { getCurrentPlayer: () => anna, Gold: 300, AddGold: (n: number) => { (GameState as any).PartyManager.Gold += n; } };
  orders = new GuestOrders({ of: () => 0 } as any, {
    creatureOf: (id) => ({ id: 100 + id }) as any,
    resend: () => {}, talk: () => {}, pazaak: () => {}, playerAction: () => {}, trade: () => {}, answer: () => {}, respec: () => {}, challenge: () => {}, sawTip: () => {}, pickCompanion: () => {}, play: () => {}, askToSave: () => {}, askToLeave: () => {}, askToTravel: () => {}, give: () => {}, giveCredits: () => {}, known: () => new Map(),
    bagOf: (id) => purses[id],
    share: (guest, _kind, data) => {
      const { open, stock, ...rest } = decodeShared(SharedEvent.Screen, data);
      endless = rest.endless;
      sent.push({ guest: guest.id, open, stock: stock.map((i: any) => `${i.id}x${i.stack}`) });
    },
  });
  for(const guest of [anna, ben]) orders.openScreen(guest, { screen: RemoteScreen.Store, target: 9 });
  sent = [];
});

describe('a shop two guests are in', () => {
  it('shows both what one of them bought, without opening it again', () => {
    expect(run(anna, OrderKind.Buy, 21)).toBeUndefined();
    orders.refreshShops([anna, ben]);
    expect(sent).toEqual([1, 2].map((guest) => ({ guest, open: false, stock: ['21x1', '22x1'] })));
    expect([bags[1].length, bags[2].length]).toEqual([1, 0]);
    orders.refreshShops([anna, ben]);
    expect(sent.length).toBe(2);
  });

  it('sells the last one once, and everyone pays from their own purse', () => {
    expect(run(anna, OrderKind.Buy, 22)).toBeUndefined();
    expect(run(ben, OrderKind.Buy, 22)).toBe('That has been sold');
    expect(run(ben, OrderKind.Buy, 21)).toBeUndefined();
    expect(run(ben, OrderKind.Buy, 21)).toBe('You can\'t afford that');
    expect([purses[1].credits, purses[2].credits, GameState.PartyManager.Gold]).toEqual([15, 0, 300]);
  });

  it('says what never runs out', () => {
    store.inventory.push(thing(23));
    orders.refreshShops([anna]);
    expect(endless).toEqual([23]);
  });

  it('follows what the host buys', () => {
    store.inventory.pop();
    orders.refreshShops([anna, ben]);
    expect(sent.map((s) => s.stock)).toEqual([['21x2'], ['21x2']]);
  });
});
