import { beforeEach, describe, expect, it } from '@jest/globals';
import { mainBag, setBagOwners, withBag } from '@engine/multiplayer/bags/guestBags';
import { giveItem } from '@engine/multiplayer/orders/giveItem';
import { GameState } from '@engine/runtime/GameState';

const thing = (tag: string, stack = 1, plot = 0): any => ({
  tag, plot, stack, getTag: () => tag, getStackSize(){ return this.stack; }, setStackSize(n: number){ this.stack = n; }, clone(){ return thing(tag, this.stack, plot); },
});
const list = (bag: any[]) => bag.map((i) => `${i.tag} ${i.stack}`);

let anna: any[];
let ben: any[];

beforeEach(() => {
  const manager: any = {
    inventory: [thing('medpac', 3), thing('saber'), thing('datapad', 1, 1)],
    acquireItem(item: any){
      const same = manager.inventory.find((i: any) => i.tag === item.tag);
      if(same) same.stack += item.stack;
      else manager.inventory.push(item);
    },
  };
  (GameState as any).InventoryManager = manager;
  anna = [thing('medpac', 1), thing('blaster')];
  ben = [];
  setBagOwners(new Map([[1, anna], [2, ben]]));
});

describe('giving something to another player', () => {
  it('takes one from the host\'s bag and adds it to the guest\'s', () => {
    giveItem(mainBag()[0], anna);
    expect(list(mainBag())).toEqual(['medpac 2', 'saber 1', 'datapad 1']);
    expect(list(anna)).toEqual(['medpac 2', 'blaster 1']);
  });

  it('hands over the last one itself, with what is fitted to it', () => {
    const saber = mainBag()[1];
    giveItem(saber, ben);
    expect(ben).toEqual([saber]);
    expect(ben[0]).toBe(saber);
    expect(list(mainBag())).toEqual(['medpac 3', 'datapad 1']);
  });

  it('goes from guest to host and from guest to guest', () => {
    withBag(anna, () => giveItem(anna[0], undefined));
    withBag(anna, () => giveItem(anna[0], ben));
    expect(list(mainBag())).toEqual(['medpac 4', 'saber 1', 'datapad 1']);
    expect([list(anna), list(ben)]).toEqual([[], ['blaster 1']]);
  });

  it('refuses story items and things the player doesn\'t have', () => {
    expect(() => giveItem(mainBag()[2], anna)).toThrow('Everyone already shares that item');
    expect(() => withBag(anna, () => giveItem(GameState.InventoryManager.inventory.find((i: any) => i.plot), undefined))).toThrow('Everyone already shares that item');
    expect(() => withBag(ben, () => giveItem(anna[0], undefined))).toThrow('You no longer have that item');
    expect(() => giveItem(undefined, anna)).toThrow('You no longer have that item');
    expect(list(mainBag())).toEqual(['medpac 3', 'saber 1', 'datapad 1']);
  });
});
