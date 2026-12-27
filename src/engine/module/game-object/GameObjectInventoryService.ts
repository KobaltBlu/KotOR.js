import type { Item } from '@engine/module/Item';
import { stackOnto } from '@engine/items/itemStacking';
import type { GameObject } from '@engine/module/game-object/GameObject';
import { isCreature } from '@engine/module/guards/isCreature';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

export class GameObjectInventoryService {
  constructor(
    private readonly host: GameObject,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  getInventory(): Item[] {
    return this.host.inventory;
  }

  hasItemByTag(sTag = ''){
    return !!this.host.getItemByTag(sTag);
  }

  /**
   * Store an item, merging into matching stacks first, otherwise ahead of the
   * others. Returns the item that
   * now holds it (an existing stack after a full merge) and marks this object
   * as its possessor, so a later destroy takes it out of this inventory.
   */
  addItem(item: Item){
    item.load();
    const stack = stackOnto(this.host.inventory, item);
    if(stack){
      item.setStackSize(0);
      stack.setPossessor?.(this.host);
      return stack;
    }
    this.host.inventory.unshift(item);
    item.setPossessor?.(this.host);
    return item;
  }

  /** Takes nCount out and returns them: the item itself when none is left, else a copy split off its stack. */
  removeItem(item: Item, nCount = 1): Item {
    if(!this.host.getInventory().includes(item)) return this.removeItemByTag(item.getTag(), nCount);
    return this.takeFrom(item, nCount);
  }

  removeItemByTag(sTag = '', nCount = 1): Item {
    const existing = this.host.getItemByTag(sTag);
    return existing ? this.takeFrom(existing, nCount) : undefined;
  }

  private takeFrom(item: Item, nCount: number): Item {
    if(nCount < item.getStackSize()) return item.split(nCount);
    // A party member's items are in the bag the party shares.
    const inventory = this.host.getInventory();
    const idx = inventory.indexOf(item);
    if(idx >= 0) inventory.splice(idx, 1);
    return item;
  }

  getItem(item: Item): Item {
    if(!item) return undefined;
    for(let i = 0; i < this.host.inventory.length; i++){
      if(this.host.inventory[i] == item) return this.host.inventory[i];
    }
    return undefined;
  }

  getItemByTag(sTag = ''): Item {
    const tag = (sTag || '').toLowerCase();
    const inventory = this.host.getInventory();
    for(let i = 0; i < inventory.length; i++){
      const item = inventory[i];
      if((item.getTag() || '').toLowerCase() == tag) return item;
    }
    return undefined;
  }

  getGold(): number {
    if(this.host.isPartyMember()) return this.runtime.getGold?.() ?? 0;
    // Everyone else carries their own credits.
    return isCreature(this.host) ? this.host.gold | 0 : 0;
  }

  addGold(nGold = 0): void {
    if(this.host.isPartyMember()) this.runtime.addGold?.(nGold);
    else if(isCreature(this.host)) this.host.gold = Math.max(0, (this.host.gold | 0) + (nGold | 0));
  }

  removeGold(nGold = 0): void {
    this.addGold(-Math.abs(nGold));
  }
}
