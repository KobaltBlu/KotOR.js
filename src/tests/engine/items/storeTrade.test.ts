import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const party = { Gold: 100, AddGold(n: number) { this.Gold += n; } };
const added: unknown[] = [];

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    get PartyManager() { return party; },
    InventoryManager: { acquireItem: (item: unknown): void => { added.push(item); }, removeItem: (): void => undefined },
  },
}));

import { buyFromStore, storeBuyPrice, storeSellPrice } from "@engine/items/storeTrade";

function stock(value: number, count: number, infinite = false): any {
  let size = count;
  return {
    template: {}, getGoldPieceValue: () => value, getStackSize: () => size, setStackSize: (n: number) => { size = n; }, isInfinite: () => infinite, clone: () => stock(value, 1),
  };
}
const shop = (...inventory: unknown[]): any => ({
  markUp: 100, markDown: 25, inventory,
  removeItem: (item: unknown) => inventory.splice(inventory.indexOf(item), 1)[0],
});

describe('trading with a store', () => {
  beforeEach(() => { party.Gold = 100; added.length = 0; });

  it('prices by the store\'s mark-up and mark-down plus the script\'s bonus, rounded down', () => {
    expect(storeBuyPrice(shop(), stock(75, 1), 10)).toBe(82);
    expect(storeSellPrice(shop(), stock(75, 1))).toBe(18);
  });

  it('takes the last one off the shelf', () => {
    const item = stock(40, 1), store = shop(item);
    expect(buyFromStore(store, item)).toBe(true);
    expect(party.Gold).toBe(60);
    expect(store.inventory).toEqual([]);
    expect(added).toHaveLength(1);
  });

  it('never runs out of infinite stock', () => {
    const item = stock(40, 1, true), store = shop(item);
    buyFromStore(store, item);
    expect(store.inventory).toEqual([item]);
    expect(item.getStackSize()).toBe(1);
  });

  it('changes nothing when the party can\'t pay', () => {
    const item = stock(101, 1), store = shop(item);
    expect(buyFromStore(store, item)).toBe(false);
    expect(party.Gold).toBe(100);
    expect(store.inventory).toEqual([item]);
    expect(added).toHaveLength(0);
  });
});
