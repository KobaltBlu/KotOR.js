import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { canCreatureEquipItem } from '@engine/menu/actionMenuUsable';
import type { Creature } from '@engine/module/creature/Creature';
import type { Item } from '@engine/module/Item';
import { GameState } from '@engine/runtime/GameState';

/** baseitems.2da item types that count as body armour: the armour classes, clothing and robes. */
const FIRST_ARMOUR_TYPE = 31;
const LAST_ARMOUR_TYPE = 38;

/** Dialog.tlk: armour can't be changed during combat. */
const ARMOUR_IN_COMBAT = 1506;

/**
 * The armour with the highest armour class among what the creature wears and
 * carries, out of what it is allowed to put on. A tie keeps the first found,
 * so worn armour stays on. A party member looks through the party's items.
 */
export function findMostEffectiveArmour(creature: Creature): Item | undefined {
  let best = creature.equipment.ARMOR?.baseItem ? creature.equipment.ARMOR : undefined;
  let bestBonus = best?.getACBonus() ?? 0;
  for(const item of creature.getInventory()){
    const type = item?.baseItem?.itemType;
    if(!(type >= FIRST_ARMOUR_TYPE && type <= LAST_ARMOUR_TYPE)) continue;
    const bonus = item.getACBonus();
    if(bonus <= bestBonus || !canCreatureEquipItem(creature, item)) continue;
    best = item;
    bestBonus = bonus;
  }
  return best;
}

/** Nobody puts armour on or takes it off while fighting; a party member is told why. */
export function refusesArmourChange(creature: Creature): boolean {
  if(!creature.combatData?.combatState) return false;
  if(creature.isPartyMember()) GameState.FeedbackMessageManager?.AddStrRef(ARMOUR_IN_COMBAT);
  return true;
}

/** Orders the creature into its best armour. */
export function equipMostEffectiveArmour(creature: Creature): void {
  const armour = findMostEffectiveArmour(creature);
  if(!armour || armour === creature.equipment.ARMOR || !creature.getCommadable()) return;
  if(refusesArmourChange(creature)) return;
  const action = new GameState.ActionFactory.ActionEquipItem();
  action.setParameter(0, ActionParameterType.DWORD, armour);
  action.setParameter(1, ActionParameterType.INT, ModuleCreatureArmorSlot.ARMOR);
  action.setParameter(2, ActionParameterType.INT, 0);
  creature.actionQueue.add(action);
}
