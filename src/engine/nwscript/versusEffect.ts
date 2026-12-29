import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { GameObject } from "@engine/module/game-object/GameObject";

/**
 * VersusEffect.
 * Sets race / alignment / trap-versus integers at type-specific slots.
 *
 * @file versusEffect.ts
 */

/** VersusRacialTypeEffect — set racialtypes row on the effect. A race outside 0-7 changes nothing. */
export function versusRacialTypeEffect(effect: GameEffect | undefined, racialType: number): GameEffect | undefined {
  if(!effect || racialType < 0 || racialType > 7) return effect;
  const t = effect.type;
  // Attack / Damage / AC / Skill: race at int[2]
  if(
    t === GameEffectType.EffectAttackIncrease ||
    t === GameEffectType.EffectAttackDecrease ||
    t === GameEffectType.EffectDamageIncrease ||
    t === GameEffectType.EffectDamageDecrease ||
    t === GameEffectType.EffectACIncrease ||
    t === GameEffectType.EffectACDecrease ||
    t === GameEffectType.EffectSkillIncrease ||
    t === GameEffectType.EffectSkillDecrease
  ){
    effect.setInt(2, racialType);
    return effect;
  }
  // Sanctuary / Invis / Conceal / Immunity: race at int[1]
  if(
    t === GameEffectType.EffectSanctuary ||
    t === GameEffectType.EffectInvisibility ||
    t === GameEffectType.EffectConcealment ||
    t === GameEffectType.EffectImmunity
  ){
    effect.setInt(1, racialType);
    return effect;
  }
  // Saving throw: race at int[3]
  if(
    t === GameEffectType.EffectSavingThrowIncrease ||
    t === GameEffectType.EffectSavingThrowDecrease
  ){
    effect.setInt(3, racialType);
    return effect;
  }
  return effect;
}

/** VersusAlignmentEffect — law/chaos + good/evil. Only the first is checked: outside 0-3 it changes nothing. */
export function versusAlignmentEffect(
  effect: GameEffect | undefined,
  lawChaos: number,
  goodEvil: number
): GameEffect | undefined {
  if(!effect || lawChaos < 0 || lawChaos > 3) return effect;
  const t = effect.type;
  if(
    t === GameEffectType.EffectAttackIncrease ||
    t === GameEffectType.EffectAttackDecrease ||
    t === GameEffectType.EffectDamageIncrease ||
    t === GameEffectType.EffectDamageDecrease ||
    t === GameEffectType.EffectACIncrease ||
    t === GameEffectType.EffectACDecrease ||
    t === GameEffectType.EffectSkillIncrease ||
    t === GameEffectType.EffectSkillDecrease
  ){
    effect.setInt(3, lawChaos);
    effect.setInt(4, goodEvil);
    return effect;
  }
  if(
    t === GameEffectType.EffectSanctuary ||
    t === GameEffectType.EffectInvisibility ||
    t === GameEffectType.EffectConcealment ||
    t === GameEffectType.EffectImmunity
  ){
    // Conceal/Immunity also write race slot then align at 2/3 for Conceal
    if(t === GameEffectType.EffectConcealment || t === GameEffectType.EffectImmunity){
      effect.setInt(2, lawChaos);
      effect.setInt(3, goodEvil);
    }else{
      effect.setInt(3, goodEvil);
    }
    return effect;
  }
  if(
    t === GameEffectType.EffectSavingThrowIncrease ||
    t === GameEffectType.EffectSavingThrowDecrease
  ){
    effect.setInt(4, lawChaos);
    effect.setInt(5, goodEvil);
    return effect;
  }
  return effect;
}

/**
 * Index of the next effect scripts can see, from `start` on: exposed effects
 * that run for a time or for good. Effects of worn items, inborn ones and
 * icons are never listed, so a script that strips effects leaves them alone.
 */
export function nextListedEffect(effects: GameEffect[], start: number): number {
  let i = start;
  for(; i < effects.length; i++){
    const effect = effects[i];
    if(!effect?.isExposed || effect.type === GameEffectType.EffectIcon) continue;
    const duration = effect.getDurationType();
    if(duration === GameEffectDurationType.TEMPORARY || duration === GameEffectDurationType.PERMANENT) break;
  }
  return i;
}

/**
 * The next effect a script's GetFirstEffect / GetNextEffect loop sees. The
 * object keeps the place, so a loop can carry on in another script. It starts
 * over once there is nothing left.
 */
export function nextEffectForScript(object: GameObject): GameEffect | undefined {
  const index = nextListedEffect(object.effects, object.effectCursor);
  const effect = object.effects[index];
  object.effectCursor = effect ? index + 1 : 0;
  return effect;
}

/**
 * VersusTrapEffect — marks supported bonus effects as trap-versus.
 * Saving-throw layout already uses type ints; stamp int[6]=1 as trap flag
 * for attack/AC/skill style effects (consumers that ignore unknown ints are fine).
 */
export function versusTrapEffect(effect: GameEffect | undefined): GameEffect | undefined {
  if(!effect) return effect;
  const t = effect.type;
  if(
    t === GameEffectType.EffectAttackIncrease ||
    t === GameEffectType.EffectAttackDecrease ||
    t === GameEffectType.EffectACIncrease ||
    t === GameEffectType.EffectACDecrease ||
    t === GameEffectType.EffectSkillIncrease ||
    t === GameEffectType.EffectSkillDecrease ||
    t === GameEffectType.EffectSavingThrowIncrease ||
    t === GameEffectType.EffectSavingThrowDecrease
  ){
    effect.setInt(6, 1);
  }
  return effect;
}
