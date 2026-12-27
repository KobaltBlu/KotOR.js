import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { CombatInformationNode } from "@engine/combat/CombatInformation";
import type { GameEffect } from "@engine/effects/GameEffect";

/**
 * The attack and damage bonuses a creature's save lists beside its other
 * combat figures, taken from the effects on it at the time.
 *
 * @file combatInformationLists.ts
 */

/** Kinds of attack a listed bonus can be limited to, and how the save writes them. */
const LISTED_ATTACKS = new Map<number, number>([[0, 6], [1, 1], [2, 2], [7, 7]]);

/** How the save writes a damage type, from its flag. */
function savedDamageType(flag: number): number {
  switch(flag){
    case 1: return 0;
    case 2: return 1;
    case 4: return 2;
  }
  return flag < 8 ? 14 : 31 - Math.clz32(flag);
}

function describe(effect: GameEffect, increase: boolean, attack: number): CombatInformationNode {
  const node = new CombatInformationNode();
  const amount = effect.getInt(0) | 0;
  node.modifier = increase ? amount : -amount;
  node.weaponWield = attack;
  node.versusRace = effect.getInt(2) | 0;
  node.versusGoodEvil = effect.getInt(4) | 0;
  return node;
}

export function describeAttackEffects(effects: GameEffect[] = []): CombatInformationNode[] {
  const list: CombatInformationNode[] = [];
  for(const effect of effects){
    const increase = effect.type === GameEffectType.EffectAttackIncrease;
    if(!increase && effect.type !== GameEffectType.EffectAttackDecrease) continue;
    const attack = LISTED_ATTACKS.get(effect.getInt(1) | 0);
    if(attack !== undefined) list.push(describe(effect, increase, attack));
  }
  return list;
}

export function describeDamageEffects(effects: GameEffect[] = []): CombatInformationNode[] {
  const list: CombatInformationNode[] = [];
  for(const effect of effects){
    const increase = effect.type === GameEffectType.EffectDamageIncrease;
    if(!increase && effect.type !== GameEffectType.EffectDamageDecrease) continue;
    const attack = LISTED_ATTACKS.get(effect.getInt(5) | 0);
    if(attack === undefined) continue;
    const node = describe(effect, increase, attack);
    node.modifierType = savedDamageType(effect.getInt(1) | 0);
    list.push(node);
  }
  return list;
}
