import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { Creature } from "@engine/module/creature/Creature";
import { describeVersus } from "@engine/effects/effectBonuses";
import { GameState } from "@engine/runtime/GameState";

/**
 * Defense from effects. int[0]=AC_*_BONUS, int[1]=amount, int[2]=race (race
 * count = any), int[4]=alignment (0 = any), int[5]=damage type it is limited to.
 */

/** Damage type value of effects that count against every kind of damage: from items, then from scripts. */
const ANY_DAMAGE = 0x4007;
const ANY_DAMAGE_SCRIPTED = 0x2007;

/** Dodge bonuses count for no more than this against an attack. */
const MAX_DODGE = 10;

const DODGE = 0;
const NATURAL = 1;
const ARMOUR = 2;
const SHIELD = 3;
const DEFLECTION = 4;

type Total = { increase: number; decrease: number };

/** Bonuses less penalties. */
export const netDefense = (total: Total): number => total.increase - total.decrease;

function isDefenseEffect(effect: GameEffect | undefined): boolean {
  return effect?.type === GameEffectType.EffectACIncrease || effect?.type === GameEffectType.EffectACDecrease;
}

/** Whether an effect counts at all times, not only against some attackers. */
function isGeneral(effect: GameEffect, raceCount: number): boolean {
  if(effect.getInt(2) !== raceCount || effect.getInt(3) || effect.getInt(4)) return false;
  // TSL leaves dodge bonuses limited to a damage type to the attack itself.
  if(GameState.GameKey !== GameEngineType.TSL) return true;
  if(effect.type !== GameEffectType.EffectACIncrease || effect.getInt(0) !== DODGE) return true;
  return effect.getInt(5) === ANY_DAMAGE || effect.getInt(5) === ANY_DAMAGE_SCRIPTED;
}

function countsAgainstDamage(effect: GameEffect, damageFlags: number): boolean {
  const limit = effect.getInt(5);
  // Both games compare these two with the wrong damage type, and no other limit counts.
  return limit === ANY_DAMAGE || (limit === 2 && damageFlags === 1) || (limit === 4 && damageFlags === 2);
}

export type DefenseEffects = { dodge: number; natural: Total; armour: Total; shield: Total; deflection: Total };

/**
 * What counts at all times. Dodge adds up; of the others only the highest
 * bonus and the highest penalty of each kind count.
 */
export function getDefenseEffects(creature: Creature): DefenseEffects {
  const { raceCount } = describeVersus();
  const totals: Total[] = [DODGE, NATURAL, ARMOUR, SHIELD, DEFLECTION].map(() => ({ increase: 0, decrease: 0 }));
  for(const effect of creature.effects){
    if(!isDefenseEffect(effect) || !isGeneral(effect, raceCount)) continue;
    const kind = effect.getInt(0) | 0;
    const amount = effect.getInt(1) | 0;
    const total = totals[kind];
    if(!total || amount < 1) continue;
    const side = effect.type === GameEffectType.EffectACIncrease ? 'increase' : 'decrease';
    total[side] = kind === DODGE ? total[side] + amount : Math.max(total[side], amount);
  }
  return {
    dodge: Math.min(netDefense(totals[DODGE]), MAX_DODGE),
    natural: totals[NATURAL],
    armour: totals[ARMOUR],
    shield: totals[SHIELD],
    deflection: totals[DEFLECTION],
  };
}

/** What counts only against this attacker or its weapon. Natural, armour and shield bonuses never do. */
export function getDefenseEffectsVersus(
  creature: Creature,
  attacker: Creature,
  damageFlags: number
): { dodge: number; deflection: number } {
  const { raceCount, race, alignment } = describeVersus(attacker);
  let dodge = 0;
  let deflection = 0;
  for(const effect of creature.effects){
    if(!isDefenseEffect(effect)) continue;
    const effectRace = effect.getInt(2);
    const effectAlignment = effect.getInt(4) | 0;
    if(effectRace === raceCount && !effectAlignment && effect.getInt(5) === ANY_DAMAGE) continue;
    if(effectRace !== raceCount && effectRace !== race) continue;
    if(effectAlignment && effectAlignment !== alignment) continue;
    if(!countsAgainstDamage(effect, damageFlags)) continue;
    const kind = effect.getInt(0) | 0;
    const amount = effect.getInt(1) | 0;
    const increase = effect.type === GameEffectType.EffectACIncrease;
    if(kind === DODGE) dodge += increase ? amount : -amount;
    else if(kind === DEFLECTION && increase) deflection = Math.max(deflection, amount);
  }
  return { dodge, deflection };
}
