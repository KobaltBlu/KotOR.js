import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GFFObject } from "@core/resource/GFFObject";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { ResourceLoader } from "@engine/loaders";
import { canCreatureEquipItem } from "@engine/menu/actionMenuUsable";
import type { Creature } from "@engine/module/creature/Creature";
import { GameState } from "@engine/runtime/GameState";

const CLOTHES_RESREF = 'g_a_clothes01';

/**
 * A party member who comes in wearing armour they can't use puts it with the
 * party's things and wears plain clothes instead: a set the party has, or a
 * new one.
 */
export async function replaceUnwearableArmor(creature: Creature): Promise<void> {
  const armor = creature.equipment?.ARMOR;
  if(!armor || canCreatureEquipItem(creature, armor)) return;
  creature.unequipSlot(ModuleCreatureArmorSlot.ARMOR, false);
  const inventory = GameState.InventoryManager;
  // Someone not in the party yet takes it off into their own things.
  const own = creature.inventory?.indexOf(armor) ?? -1;
  if(own >= 0) creature.inventory.splice(own, 1);
  if(!inventory.inventory.includes(armor)) inventory.addItem(armor);

  let clothes = inventory.getItemByTag(CLOTHES_RESREF);
  if(!clothes){
    const buffer = ResourceLoader.loadCachedResource(ResourceTypes.uti, CLOTHES_RESREF);
    if(!buffer) return;
    clothes = inventory.addItem(new GFFObject(buffer));
  }
  await creature.equipItem(ModuleCreatureArmorSlot.ARMOR, clothes);
}
