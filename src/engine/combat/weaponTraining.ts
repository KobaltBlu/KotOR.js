/**
 * What a creature's weapon feats add to its attacks and damage with a weapon.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file weaponTraining.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import { CombatFeatType } from "@core/enums/combat/CombatFeatType";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";

const LIGHTSABERS = [8, 9, 10];

/** baseitems.2da names the feat that counts for each weapon; 0 and blank are none. */
function hasNamedFeat(creature: Creature, feat: number | undefined): boolean {
  return !!feat && feat > 0 && !!creature.getHasFeat(feat);
}

/** To-hit bonus from Weapon Focus and TSL's superior lightsaber focus. */
export function getWeaponFocusBonus(creature: Creature, weapon: Item): number {
  let bonus = hasNamedFeat(creature, weapon.baseItem?.focFeat) ? 1 : 0;
  if(LIGHTSABERS.includes(weapon.baseItemId)){
    for(let rank = 3; rank > 0; rank--){
      if(creature.getHasFeat(CombatFeatType.SUPER_WEAPON_FOCUS_LIGHTSABER_I + rank - 1)) return bonus + rank;
    }
  }
  return bonus;
}

/** Damage bonus from Weapon Specialization. */
export function getWeaponSpecializationBonus(creature: Creature, weapon: Item): number {
  return hasNamedFeat(creature, weapon.baseItem?.specFeat) ? 2 : 0;
}
