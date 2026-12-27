import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ModuleItemCostTable } from "@core/enums/module/ModuleItemCostTable";
import { ModuleItemProperty } from "@core/enums/module/ModuleItemProperty";
import { logAbilityReduced } from "@engine/combat/combatLog";
import { GameState } from "@engine/runtime/GameState";
import { hasImmunityType } from "@engine/effects/hasteSlow";
import { isSetStateImmune } from "@engine/effects/setStateEffect";
import { getCostTableNumber } from "@engine/items/equippedItemEffects";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";

/**
 * What a weapon does to the target of a hit beside damage: stun batons,
 * poisoned blades, sonic weapons and so on (iprp_onhit.2da).
 *
 * @file weaponOnHitEffects.ts
 */

/** Rows of iprp_onhit.2da. */
export enum OnHitType {
  SLEEP = 0,
  STUN = 1,
  PARALYZE = 2,
  CONFUSION = 3,
  FEAR = 4,
  SLOW = 5,
  ABILITY_DAMAGE = 6,
  POISON = 7,
  SLAY_RACE = 8,
  /** Neither game does anything for this one. */
  SLAY_ALIGNMENT = 9,
  INSTANT_DEATH = 10,
  /** TSL only. */
  KNOCKDOWN = 11,
}

/** SAVING_THROW_*: 0 when the target gets none. */
type OnHitSave = { save: 0 | 1 | 2 | 3; saveType: number };

const ON_HIT_SAVES: Record<number, OnHitSave> = {
  [OnHitType.SLEEP]: { save: 3, saveType: 10 },
  [OnHitType.STUN]: { save: 3, saveType: 10 },
  [OnHitType.PARALYZE]: { save: 1, saveType: 0x12 },
  [OnHitType.CONFUSION]: { save: 3, saveType: 10 },
  [OnHitType.FEAR]: { save: 3, saveType: 8 },
  [OnHitType.SLOW]: { save: 3, saveType: 0 },
  [OnHitType.ABILITY_DAMAGE]: { save: 2, saveType: 0 },
  [OnHitType.POISON]: { save: 0, saveType: 0 },
  [OnHitType.SLAY_RACE]: { save: 1, saveType: 4 },
  [OnHitType.SLAY_ALIGNMENT]: { save: 1, saveType: 4 },
  [OnHitType.INSTANT_DEATH]: { save: 0, saveType: 0 },
  [OnHitType.KNOCKDOWN]: { save: 1, saveType: 0 },
};

/** Hits that put the target in a state for some rounds, and what is shown with it. */
const ON_HIT_STATES: Record<number, { state: number; impact?: number; visuals: number[]; icon: number }> = {
  [OnHitType.SLEEP]: { state: GameEffectSetStateType.SLEEP, impact: 0x5e, visuals: [7, 0xcf], icon: 0x1b },
  [OnHitType.STUN]: { state: GameEffectSetStateType.CUT_SCENE_STUNNED, visuals: [0xd0, 0xcf], icon: 0x1d },
  [OnHitType.PARALYZE]: { state: GameEffectSetStateType.CUT_SCENE_PARALYZE, visuals: [0xe8, 0x52, 0xcf], icon: 0x0f },
  [OnHitType.CONFUSION]: { state: GameEffectSetStateType.CONFUSED, visuals: [0xd0, 0xcf], icon: 0x11 },
  [OnHitType.FEAR]: { state: GameEffectSetStateType.FRIGHTENED, visuals: [0xda, 0xcf], icon: 6 },
};

/** Save DC when the property names none. */
const DEFAULT_DC = 20;
const ABILITY_DAMAGE_SECONDS = 30;
const ABILITY_DAMAGE_POINTS = 1;
const IMMUNITY_SLOW = 9;
const KNOCKDOWN_SECONDS = 0.1;

function isImmune(target: Creature, attacker: Creature, type: OnHitType): boolean {
  if(type === OnHitType.SLOW) return hasImmunityType(target, IMMUNITY_SLOW, attacker);
  const state = ON_HIT_STATES[type]?.state;
  return state !== undefined && isSetStateImmune(target, state, false, attacker);
}

function savesAgainst(target: Creature, attacker: Creature, type: OnHitType, dc: number): boolean {
  const { save, saveType } = ON_HIT_SAVES[type];
  switch(save){
    case 1: return !!target.fortitudeSave(dc, saveType, attacker);
    case 2: return !!target.reflexSave(dc, saveType, attacker);
    case 3: return !!target.willSave(dc, saveType, attacker);
    default: return false;
  }
}

function build(attacker: Creature, target: Creature, type: OnHitType, param: number, seconds: number): GameEffect[] {
  const factory = GameState.GameEffectFactory;
  const make = <T extends GameEffect>(effect: T, durationType: GameEffectDurationType, duration: number, ...ints: number[]): T => {
    effect.setCreator(attacker);
    effect.setDurationType(durationType);
    effect.setDuration(duration);
    ints.forEach((value, i) => effect.setInt(i, value));
    return effect;
  };
  const visual = (id: number, duration = 0) => make(
    new factory.EffectVisualEffect(),
    duration ? GameEffectDurationType.TEMPORARY : GameEffectDurationType.INSTANT, duration, id
  );
  /** Linked effects end together. */
  const link = (main: GameEffect, durationType: GameEffectDurationType, duration: number, ...others: GameEffect[]): GameEffect => (
    others.reduce((linked, other) => make(new factory.EffectLink(linked, other), durationType, duration), main)
  );
  const icon = (id: number, durationType: GameEffectDurationType, duration: number) => make(new factory.EffectIcon(), durationType, duration, id);
  const TEMPORARY = GameEffectDurationType.TEMPORARY;
  const INSTANT = GameEffectDurationType.INSTANT;

  const state = ON_HIT_STATES[type];
  if(state){
    return [
      ...(state.impact ? [visual(state.impact)] : []),
      link(
        make(new factory.EffectSetState(), TEMPORARY, seconds, state.state), TEMPORARY, seconds,
        ...state.visuals.map((id) => visual(id, seconds)), icon(state.icon, TEMPORARY, seconds)
      ),
    ];
  }

  switch(type){
    case OnHitType.SLOW:
      return [
        visual(0x5f),
        link(make(new factory.EffectSlow(), TEMPORARY, seconds), TEMPORARY, seconds, visual(0xcf, seconds), icon(0x1c, TEMPORARY, seconds)),
      ];
    case OnHitType.ABILITY_DAMAGE:
      return [
        visual(0x5b, ABILITY_DAMAGE_SECONDS),
        link(
          make(new factory.EffectAbilityDecrease(), TEMPORARY, ABILITY_DAMAGE_SECONDS, param, ABILITY_DAMAGE_POINTS),
          TEMPORARY, ABILITY_DAMAGE_SECONDS, icon(0x1c, TEMPORARY, ABILITY_DAMAGE_SECONDS)
        ),
      ];
    case OnHitType.POISON: {
      // The poison ends by its own clock and takes the icon with it.
      const PERMANENT = GameEffectDurationType.PERMANENT;
      return [link(make(new factory.EffectPoison(), PERMANENT, 0, param), PERMANENT, 0, icon(0x17, PERMANENT, 0))];
    }
    case OnHitType.SLAY_RACE:
      if(target.getRace() !== param) return [];
      return [visual(0x32), make(new factory.EffectDeath(), INSTANT, 0, 0, 1)];
    case OnHitType.INSTANT_DEATH:
      return [make(new factory.EffectDeath(), INSTANT, 0, 0, 1)];
    case OnHitType.KNOCKDOWN:
      return [make(new factory.EffectForcePushed(), TEMPORARY, KNOCKDOWN_SECONDS)];
  }
  return [];
}

/**
 * Roll every on-hit property of the weapon that just hit and return the
 * effects to put on the target. Gloves count as the weapon of an unarmed hit.
 *
 * Rows whose first parameter is the duration table get their chance and rounds
 * there, and a round lasts 6 seconds in K1 and 3 in TSL. The others always try,
 * except for slaying a race or alignment, which have no chance of their own.
 */
export function createWeaponOnHitEffects(attacker: Creature, target: Creature, weapon: Item | undefined): GameEffect[] {
  const properties = (weapon?.properties ?? []).filter((p) => p.is(ModuleItemProperty.OnHit) && p.isUseable());
  if(!properties.length) return [];
  const isTSL = GameState.GameKey === GameEngineType.TSL;
  const onHitTable = GameState.TwoDAManager?.datatables?.get('iprp_onhit');
  const durationTable = GameState.TwoDAManager?.datatables?.get('iprp_onhitdur');
  const effects: GameEffect[] = [];
  // Both carry over from one property to the next.
  let chance = 0;
  let rounds = 0;
  for(const property of properties){
    const type = property.subType as OnHitType;
    if(!ON_HIT_SAVES[type] || (type === OnHitType.KNOCKDOWN && !isTSL)) continue;
    const timed = type <= OnHitType.SLOW;
    if(!timed && type !== OnHitType.SLAY_RACE && type !== OnHitType.SLAY_ALIGNMENT) chance = 100;
    if(parseInt(onHitTable?.rows?.[type]?.param1resref, 10) === 1){
      const row = durationTable?.rows?.[property.param1Value];
      chance = parseInt(row?.effectchance, 10) || 0;
      rounds = parseInt(row?.durationrounds, 10) || 0;
    }
    if(timed && rounds <= 0) continue;
    if(chance !== 100 && Math.floor(Math.random() * 100) >= chance) continue;
    const dc = getCostTableNumber(ModuleItemCostTable.OnHitDC_saves, property.costValue) || DEFAULT_DC;
    if(savesAgainst(target, attacker, type, dc) || isImmune(target, attacker, type)) continue;
    effects.push(...build(attacker, target, type, property.param1Value, rounds * (isTSL ? 3 : 6)));
    if(type === OnHitType.ABILITY_DAMAGE){
      logAbilityReduced(target, attacker, property.param1Value, ABILITY_DAMAGE_POINTS, ABILITY_DAMAGE_SECONDS);
    }
  }
  return effects;
}
