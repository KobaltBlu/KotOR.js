import { GameObjectInventoryService } from '@engine/module/game-object/GameObjectInventoryService';

class FakeItem {
  possessor: any = undefined;
  baseItem = { stacking: 10 };
  constructor(public tag: string, public stack: number){}
  load(){}
  getTag(){ return this.tag; }
  getStackSize(){ return this.stack; }
  setStackSize(n: number){ this.stack = n; }
  setPossessor(o: any){ this.possessor = o; }
}

function makeHost(){
  const host: any = { inventory: [] as FakeItem[] };
  host.getInventory = () => host.inventory;
  host.getItemByTag = (t: string) => host.inventory.find((i: FakeItem) => i.getTag() === t);
  return host;
}

describe('GameObjectInventoryService.addItem possessor', () => {
  it('marks the host as possessor of a newly stored item', () => {
    const host = makeHost();
    const svc = new GameObjectInventoryService(host, {} as any);
    const grenade = new FakeItem('g_w_firegren001', 1);
    const stored = svc.addItem(grenade as any);
    expect(stored).toBe(grenade);
    expect(host.inventory).toEqual([grenade]);
    expect(grenade.possessor).toBe(host);
  });

  it('returns the existing stack, owned by the host, when the item merges fully', () => {
    const host = makeHost();
    const svc = new GameObjectInventoryService(host, {} as any);
    const first = new FakeItem('g_w_firegren001', 1);
    svc.addItem(first as any);
    const second = new FakeItem('g_w_firegren001', 1);
    const stored = svc.addItem(second as any);
    expect(stored).toBe(first);
    expect(first.getStackSize()).toBe(2);
    expect(host.inventory).toEqual([first]);
    expect(first.possessor).toBe(host);
  });
});
