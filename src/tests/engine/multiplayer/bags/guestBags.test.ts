import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { InventoryManager } from '@engine/managers/InventoryManager';
import { bagHolding, bagOf, carriedBy, creditsOf, mainBag, mainCredits, openBag, setBagOwners, withBag, withBagOf, withStandIn } from '@engine/multiplayer/bags/guestBags';
import { setPrivateThings } from '@engine/multiplayer/private-talks/privateThings';
import { GameState } from '@engine/runtime/GameState';

class FakeItem {
  stack = 1;
  upgrades = 0;
  newItem = 0;
  constructor(public tag: string, public plot = false){}
  getTag(){ return this.tag; }
  getStackSize(){ return this.stack; }
  setStackSize(size: number){ this.stack = size; }
  getBaseItemId(){ return 0; }
  initProperties(){}
  setInfinite(){}
  setPossessor(){}
  load(){ return true; }
  destroy(){}
  clone(){ return new FakeItem(this.tag, this.plot); }
}

const guest: any = { id: 7 };
const other: any = { id: 8 };
const host: any = { id: 1 };
let bag: any[];
let otherBag: any[];
let purse: any;
let otherPurse: any;
const tags = (items: any[]) => items.map((i) => i.tag);
const add = (tag: string, plot = false) => InventoryManager.acquireItem(new FakeItem(tag, plot) as any);

beforeEach(() => {
  (GameState as any).InventoryManager = InventoryManager;
  (GameState as any).PartyManager = { Player: host, party: [host, guest, other], Gold: 500 };
  (GameState as any).Module = { Area: { Item: FakeItem } };
  (GameState as any).UINotificationManager = { EnableUINotificationIconType: jest.fn() };
  InventoryManager.inventory = [new FakeItem('sword'), new FakeItem('passcard', true), new FakeItem('medpac')] as any;
  bag = [new FakeItem('rifle')];
  otherBag = [new FakeItem('robe')];
  purse = { items: bag, credits: 40 };
  otherPurse = { items: otherBag, credits: 7 };
  setBagOwners(new Map([[7, purse], [8, otherPurse]]));
});

describe('guests\' bags', () => {
  it('show a guest their own things and the story items', () => {
    expect(withBagOf(guest, () => tags(InventoryManager.inventory))).toEqual(['rifle', 'passcard']);
    expect(tags(InventoryManager.inventory)).toEqual(['sword', 'passcard', 'medpac']);
  });

  it('put what a guest picks up in their bag, and story items where everyone has them', () => {
    withBagOf(guest, () => { add('stim'); add('datapad', true); });
    expect(tags(bag)).toEqual(['rifle', 'stim']);
    expect(tags(InventoryManager.inventory)).toEqual(['sword', 'passcard', 'medpac', 'datapad']);
  });

  it('keep a story item that every player has their own of', () => {
    setPrivateThings(['item crystal']);
    withBagOf(guest, () => add('crystal', true));
    expect(tags(bag)).toEqual(['rifle', 'crystal']);
    expect(tags(InventoryManager.inventory)).toEqual(['sword', 'passcard', 'medpac']);
    expect(InventoryManager.findElsewhere('crystal')).toBeUndefined();
    setPrivateThings([]);
  });

  it('do not stack a guest\'s items onto the host\'s', () => {
    withBagOf(guest, () => add('medpac'));
    expect(tags(bag)).toEqual(['rifle', 'medpac']);
    expect(InventoryManager.inventory.map((i) => i.getStackSize())).toEqual([1, 1, 1]);
  });

  it('give up a story item for everyone', () => {
    withBagOf(guest, () => InventoryManager.removeItem(InventoryManager.inventory[1]));
    expect(tags(InventoryManager.inventory)).toEqual(['sword', 'medpac']);
  });

  it('give up an item whoever asks for it', () => {
    InventoryManager.removeItem(bag[0]);
    expect(bag).toEqual([]);
    withBagOf(guest, () => InventoryManager.removeItem(mainBag()[0]));
    expect(tags(InventoryManager.inventory)).toEqual(['passcard', 'medpac']);
  });

  it('are searched after the one in use, story items once', () => {
    expect(InventoryManager.getItemByTag('RIFLE')).toBe(false);
    expect(InventoryManager.findElsewhere('RIFLE')).toBe(bag[0]);
    expect(tags(InventoryManager.everythingCarried())).toEqual(['sword', 'passcard', 'medpac', 'rifle', 'robe']);
    expect(withBagOf(guest, () => tags(InventoryManager.everythingCarried()))).toEqual(['rifle', 'passcard', 'sword', 'medpac', 'robe']);
    withBagOf(guest, () => {
      const card = InventoryManager.inventory[1];
      InventoryManager.removeItem(card);
      expect(bagHolding(card)).toBeUndefined();
    });
  });

  it('take turns when one player\'s work sets off another\'s', () => {
    withBagOf(guest, () => {
      add('stim');
      withBagOf(other, () => add('gloves'));
      withBag(undefined, () => add('grenade'));
      expect(tags(InventoryManager.inventory)).toEqual(['rifle', 'stim', 'passcard']);
    });
    expect(tags(otherBag)).toEqual(['robe', 'gloves']);
    expect(tags(InventoryManager.inventory)).toEqual(['sword', 'passcard', 'medpac', 'grenade']);
  });

  it('are put away when the work fails', () => {
    expect(() => withBagOf(guest, () => { throw new Error('no'); })).toThrow('no');
    expect(openBag()).toBeUndefined();
    expect(tags(InventoryManager.inventory)).toEqual(['sword', 'passcard', 'medpac']);
  });

  it('are what the party member who has one uses', () => {
    expect(tags(carriedBy(guest))).toEqual(['rifle', 'passcard']);
    expect(carriedBy(host)).toBe(InventoryManager.inventory);
    withBagOf(guest, () => expect(carriedBy(host)).toBe(mainBag()));
  });

  it('hold credits of their own', () => {
    withBagOf(guest, () => {
      expect([GameState.PartyManager.Gold, mainCredits(), creditsOf(guest), creditsOf(host), creditsOf(other)]).toEqual([40, 500, 40, 500, 7]);
      GameState.PartyManager.Gold -= 15;
      expect(creditsOf(guest)).toBe(25);
      withBagOf(other, () => { GameState.PartyManager.Gold += 3; });
      withBagOf(host, () => { GameState.PartyManager.Gold += 100; });
    });
    expect([GameState.PartyManager.Gold, purse.credits, otherPurse.credits]).toEqual([600, 25, 10]);
    expect([creditsOf(host), creditsOf(guest), creditsOf(other)]).toEqual([600, 25, 10]);
  });

  it('give the credits back when the work fails', () => {
    expect(() => withBagOf(guest, () => { GameState.PartyManager.Gold = 1; throw new Error('no'); })).toThrow('no');
    expect([GameState.PartyManager.Gold, purse.credits]).toEqual([500, 1]);
  });

  it('count as the host\'s character\'s while they stand in for the guest', () => {
    GameState.PartyManager.Player = host;
    withStandIn(purse, () => {
      expect([creditsOf(host), creditsOf(other)]).toEqual([40, 7]);
      withBagOf(host, () => { GameState.PartyManager.Gold += 10; add('reward'); });
      // Handing something to the host themselves is still possible.
      withBag(undefined, () => { GameState.PartyManager.Gold += 1; });
    });
    expect([GameState.PartyManager.Gold, purse.credits]).toEqual([501, 50]);
    expect(bag.map((i) => i.getTag())).toContain('reward');
    expect(bagOf(host)).toBeUndefined();
  });

  it('change nothing in a game without guests', () => {
    setBagOwners(new Map());
    const before = InventoryManager.inventory;
    withBagOf(guest, () => { expect(InventoryManager.inventory).toBe(before); add('stim'); GameState.PartyManager.Gold += 5; });
    expect(GameState.PartyManager.Gold).toBe(505);
    expect(tags(before)).toEqual(['sword', 'passcard', 'medpac', 'stim']);
  });
});
