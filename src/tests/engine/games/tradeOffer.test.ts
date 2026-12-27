import { beforeEach, describe, expect, it } from '@jest/globals';
import { TradeOffer } from '@engine/games/tradeOffer';

let bag: any[];
let gold: number;
let offer: TradeOffer;

const item = (id: number, stackSize: number) => ({ id, stackSize, getStackSize(){ return this.stackSize; } });
const show = (items: any[]) => items.map((it) => [it.id, it.getStackSize()]);

beforeEach(() => {
  bag = [item(1, 1), item(2, 5)];
  gold = 30;
  offer = new TradeOffer(() => bag, () => gold);
});

describe('TradeOffer', () => {
  it('splits stacks between the bag and the offer without touching the bag', () => {
    offer.add(1, 1);
    offer.add(2, 2);
    expect(show(offer.offered)).toEqual([[1, 1], [2, 2]]);
    expect(show(offer.rest)).toEqual([[2, 3]]);
    expect(show(bag)).toEqual([[1, 1], [2, 5]]);
    offer.add(2, -1);
    offer.add(1, -9);
    expect(show(offer.offered)).toEqual([[2, 1]]);
  });

  it('never offers more than the player has', () => {
    offer.add(2, 99);
    offer.add(7, 1);
    expect(show(offer.offered)).toEqual([[2, 5]]);
    bag[1].stackSize = 3;
    expect(show(offer.offered)).toEqual([[2, 3]]);
    expect(offer.rest.map(({ id }) => id)).toEqual([1]);
    bag.pop();
    expect(offer.offered).toEqual([]);
  });

  it('steps credits from nothing to everything and around', () => {
    offer.fewerCredits();
    expect(offer.credits).toBe(30);
    offer.moreCredits();
    expect(offer.credits).toBe(0);
    offer.moreCredits();
    expect(offer.credits).toBe(1);
    offer.fewerCredits();
    expect(offer.credits).toBe(0);
    offer.fewerCredits();
    gold = 12;
    expect(offer.credits).toBe(12);
    gold = 0;
    offer.moreCredits();
    offer.fewerCredits();
    expect(offer.credits).toBe(0);
  });
});
