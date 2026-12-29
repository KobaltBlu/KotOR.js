import type { Item } from '@engine/module/Item';
import { stackOnto } from '@engine/items/itemStacking';
import { logCreditsChange } from '@engine/items/creditsLog';
import type { GameObject } from '@engine/module/game-object/GameObject';
import { withBagOf } from '@engine/multiplayer/bags/guestBags';
import { isCreature } from '@engine/module/guards/isCreature';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

const MAX_GOLD = 999999999;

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

  /**
   * Takes nCount out and returns them: the item itself when none is left, else a copy split off its stack.
   * A worn item is taken off first. Nothing else is taken for an item that isn't here.
   */
  removeItem(item: Item, nCount = 1): Item | undefined {
    if(this.host.getInventory().includes(item)) return this.takeFrom(item, nCount);
    // In TSL what one party member wears belongs to them all.
    const isTSL = this.runtime.getGameKey?.() === 'k2';
    const owners = isTSL && this.host.isPartyMember() ? this.runtime.getParty?.() ?? [] : [this.host];
    for(const owner of owners){
      if(!isCreature(owner) || !Object.values(owner.equipment ?? {}).includes(item)) continue;
      // Marked so that it doesn't go back into the bag.
      item.removingFromPossessor = true;
      try{
        owner.unequipItem(item);
      }finally{
        item.removingFromPossessor = false;
      }
      return item;
    }
    return undefined;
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
    if(this.host.isPartyMember()) return withBagOf(this.host, () => this.runtime.getGold?.() ?? 0);
    // Everyone else carries their own credits.
    return isCreature(this.host) ? this.host.gold | 0 : 0;
  }

  addGold(nGold = 0, log = true): void {
    const held = this.getGold();
    if(this.host.isPartyMember()) withBagOf(this.host, () => this.runtime.addGold?.(nGold));
    else if(isCreature(this.host)) this.host.gold = Math.min(MAX_GOLD, Math.max(0, held + (nGold | 0)));
    if(log) logCreditsChange(this.host, this.getGold() - held);
  }

  removeGold(nGold = 0): void {
    this.addGold(-Math.abs(nGold));
  }
}
