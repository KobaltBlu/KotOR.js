import { ModuleItemProperty } from "@core/enums/module/ModuleItemProperty";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";

/**
 * The item a creature would use to produce a power instead of casting it:
 * a grenade, a medpac, a stim.
 *
 * Equipped items come first, then backpack items that cannot be equipped.
 * The match is an activatable Cast Spell property for that power whose
 * upgrade (if any) is installed; a backpack item may also qualify on charges.
 *
 * @file itemForPower.ts
 */
export interface ItemForPower {
  item: Item;
  propertyIndex: number;
}

function castsPower(item: Item, spellId: number, allowCharges: boolean): number {
  const properties = item?.properties ?? [];
  for(let i = 0; i < properties.length; i++){
    const property = properties[i];
    if(!property?.is?.(ModuleItemProperty.CastSpell)) continue;
    if((property.subType | 0) !== spellId) continue;
    const upgradeType = property.upgradeType;
    const upgraded = upgradeType == null || upgradeType < 0 || upgradeType === 255
      || ((item.upgrades | 0) & (1 << upgradeType)) !== 0;
    if(!upgraded) continue;
    const usable = property.useable !== 0 || (allowCharges && (item.charges | 0) > 0);
    if(!usable) continue;
    return i;
  }
  return -1;
}

export function findItemForPower(creature: Creature | undefined, spellId: number): ItemForPower | undefined {
  if(!creature) return undefined;
  const id = spellId | 0;

  const equipped = Object.values(creature.equipment ?? {}) as (Item | undefined)[];
  for(const item of equipped){
    if(!item) continue;
    const propertyIndex = castsPower(item, id, false);
    if(propertyIndex >= 0) return { item, propertyIndex };
  }

  const backpack = (creature.getInventory?.() ?? creature.inventory ?? []) as Item[];
  for(const item of backpack){
    if(!item) continue;
    if((item.baseItem?.equipableSlots | 0) !== 0) continue;
    const propertyIndex = castsPower(item, id, true);
    if(propertyIndex >= 0) return { item, propertyIndex };
  }
  return undefined;
}
