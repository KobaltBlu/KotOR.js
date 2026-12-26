import type { Creature } from "@engine/module/creature/Creature";
import { CombatFeatType } from "@core/enums/combat/CombatFeatType";
import { GameState } from "@engine/runtime/GameState";

/**
 * The flash or sparks a special attack plays on the attacker's weapon.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file specialAttackVisuals.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Combat animation weapon digits. */
const SINGLE_BLADE = 2;
const DOUBLE_BLADE = 3;
const TWO_BLADES = 4;
const TWO_PISTOLS = 6;

/**
 * visualeffects.2da rows: one for every weapon, or [one or two blades,
 * double blade] for melee. The basic feats have none, except Sniper Shot.
 */
const SPECIAL_ATTACK_VISUALS: Readonly<Record<number, number | readonly [number, number]>> = {
  [CombatFeatType.IMPROVED_POWER_ATTACK]: [4027, 4012],
  [CombatFeatType.MASTER_POWER_ATTACK]: [4028, 4019],
  [CombatFeatType.IMPROVED_CRITICAL_STRIKE]: [4025, 4014],
  [CombatFeatType.MASTER_CRITICAL_STRIKE]: [4026, 4018],
  [CombatFeatType.IMPROVED_FLURRY]: [4030, 4021],
  [CombatFeatType.MASTER_FLURRY]: [4031, 4017],
  [CombatFeatType.IMPROVED_POWER_BLAST]: 4013,
  [CombatFeatType.MASTER_POWER_BLAST]: 4029,
  [CombatFeatType.SNIPER_SHOT]: 4038,
  [CombatFeatType.IMPROVED_SNIPER_SHOT]: 4015,
  [CombatFeatType.MASTER_SNIPER_SHOT]: 4020,
  [CombatFeatType.IMPROVED_RAPID_SHOT]: 4022,
  [CombatFeatType.MASTER_RAPID_SHOT]: 4016,
};

/** visualeffects.2da row for a special attack, 0 when it shows nothing. */
export function getSpecialAttackVisual(featId: number, weaponDigit: number): number {
  const visual = SPECIAL_ATTACK_VISUALS[featId];
  if(!visual) return 0;
  if(typeof visual === 'number') return visual;
  if(weaponDigit === DOUBLE_BLADE) return visual[1];
  return weaponDigit === SINGLE_BLADE || weaponDigit === TWO_BLADES ? visual[0] : 0;
}

/** Play a special attack's visual on the weapon, or on both when there are two. */
export function playSpecialAttackVisual(creature: Creature, featId: number, ranged: boolean): void {
  const weaponDigit = creature.getCombatAnimationWeaponType();
  const visualId = getSpecialAttackVisual(featId, weaponDigit);
  if(!visualId) return;

  const resRef = GameState.TwoDAManager.datatables.get('visualeffects')?.getByID(visualId)?.imp_impact_node;
  if(!resRef || resRef === '****') return;

  const node = ranged ? 'bullethook' : '';
  void creature.equipment.RIGHTHAND?.playSpecialAttackVisual(resRef, node);
  if(weaponDigit === TWO_BLADES || weaponDigit === TWO_PISTOLS){
    void creature.equipment.LEFTHAND?.playSpecialAttackVisual(resRef, node);
  }
}
