import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Item } from "@engine/module/Item";
import type { TalentObject } from "@engine/talents/TalentObject";
import { findItemForPower, type ItemForPower } from "@engine/combat/itemForPower";
import { canUseItemForMenu } from "@engine/menu/actionMenuUsable";

/** The item a power talent is used from: the one it was picked from, else the first that gives the power. */
export function itemForTalent(creature: Creature, talent: TalentObject): ItemForPower | undefined {
  if(talent.item && talent.itemPropertyIndex >= 0){
    return { item: talent.item as Item, propertyIndex: talent.itemPropertyIndex };
  }
  return findItemForPower(creature, talent.id);
}

/** Order the item used on someone, or with no target on a spot. Items the creature may not use stay unused. */
export function useItemPower(
  creature: Creature,
  { item, propertyIndex }: ItemForPower,
  spellId: number,
  target: GameObject | undefined,
  spot?: { x: number; y: number; z: number }
): void {
  if(!canUseItemForMenu(creature, item)) return;
  item.scheduleItemCastSpell(creature, target, spellId, {
    activePropertyIndex: propertyIndex,
    ...(spot && { spot }),
  });
}
