import { isGuestHero } from "@engine/multiplayer/hero/storyParty";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { EffectAbilityIncrease } from "@engine/effects/EffectAbilityIncrease";
import { EffectDamageIncrease } from "@engine/effects/EffectDamageIncrease";
import { EffectIcon } from "@engine/effects/EffectIcon";
import { EffectImmunity } from "@engine/effects/EffectImmunity";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { Creature } from "@engine/module/creature/Creature";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameState } from "@engine/runtime/GameState";

/**
 * The bonuses a character at the very top (100) or bottom (0) of the alignment
 * scale holds, by Jedi class. Everyone gets the icon; the bonuses only go to
 * the players' own characters.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file alignmentMastery.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const ABILITY_STRENGTH = 0;
const ABILITY_DEXTERITY = 1;
const ABILITY_CONSTITUTION = 2;
const ABILITY_WISDOM = 4;
const ABILITY_CHARISMA = 5;
const ABILITY_BONUS = 3;

const IMMUNITY_TYPE_POISON = 2;

/** iprp_damagecost row for 1d8. */
const DAMAGE_BONUS_1D8 = 8;
/** Bludgeoning and piercing together. */
const DAMAGE_TYPE_BLUDGEONING_PIERCING = 3;

/** effecticon.2da rows. */
const ICON_LIGHT = 60;
const ICON_DARK_K1 = 61;
const ICON_DARK_TSL = 62;

type JediPath = 'guardian' | 'consular' | 'sentinel';

const isTSL = () => GameState.GameKey === GameEngineType.TSL;

/** TSL's prestige classes count with the class they grow out of. */
function jediPath(classId: number): JediPath | undefined {
  switch(classId){
    case 3: return 'guardian';
    case 4: return 'consular';
    case 5: return 'sentinel';
  }
  if(!isTSL()) return undefined;
  switch(classId){
    case 11: case 14: return 'guardian';
    case 12: case 15: return 'consular';
    case 13: case 16: return 'sentinel';
  }
  return undefined;
}

/**
 * Add a bonus that lives and goes with the mastery effect. It isn't restored
 * from a save: the mastery effect brings it back when it is applied again.
 */
function addLinked(parent: GameEffect, child: GameEffect){
  child.setSubTypeUnMasked(parent.getSubTypeUnMasked());
  child.setCreator(parent.creator);
  child.setId(parent.id);
  child.setIsExposed(false);
  child.setSkipOnLoad(true);
  parent.object.addEffect(child, parent.getDurationType());
}

function abilityBonus(ability: number): EffectAbilityIncrease {
  const effect = new EffectAbilityIncrease();
  effect.setInt(0, ability);
  effect.setInt(1, ABILITY_BONUS);
  return effect;
}

function weaponDamageBonus(hand: number): EffectDamageIncrease {
  const effect = new EffectDamageIncrease();
  effect.setInt(0, DAMAGE_BONUS_1D8);
  effect.setInt(1, DAMAGE_TYPE_BLUDGEONING_PIERCING);
  effect.setInt(2, GameState.SWRuleSet?.racialTypeCount ?? 0);
  effect.setInt(5, hand);
  return effect;
}

function addIcon(parent: GameEffect, icon: number){
  const effect = new EffectIcon();
  effect.setInt(0, icon);
  addLinked(parent, effect);
}

function ownPaths(creature: Creature): JediPath[] {
  if(!creature.isOwnPlayerCharacter() && !isGuestHero(creature)) return [];
  return (creature.classes || [])
    .map((cls) => jediPath(cls?.id ?? -1))
    .filter((path): path is JediPath => !!path);
}

export function applyLightMastery(parent: GameEffect){
  const creature = parent.object;
  if(!isCreature(creature)) return;
  for(const path of ownPaths(creature)){
    if(path === 'guardian') addLinked(parent, abilityBonus(ABILITY_STRENGTH));
    else if(path === 'sentinel') addLinked(parent, abilityBonus(ABILITY_CONSTITUTION));
    else addLinked(parent, abilityBonus(isTSL() ? ABILITY_WISDOM : ABILITY_CHARISMA));
  }
  addIcon(parent, ICON_LIGHT);
}

export function applyDarkMastery(parent: GameEffect){
  const creature = parent.object;
  if(!isCreature(creature)) return;
  for(const path of ownPaths(creature)){
    if(path === 'guardian'){
      addLinked(parent, weaponDamageBonus(1));
      addLinked(parent, weaponDamageBonus(2));
    }else if(path === 'sentinel'){
      if(isTSL()){
        addLinked(parent, abilityBonus(ABILITY_DEXTERITY));
      }else{
        const immunity = new EffectImmunity();
        immunity.setInt(0, IMMUNITY_TYPE_POISON);
        immunity.setInt(1, GameState.SWRuleSet?.racialTypeCount ?? 0);
        immunity.setInt(2, 0);
        addLinked(parent, immunity);
      }
    }
  }
  addIcon(parent, isTSL() ? ICON_DARK_TSL : ICON_DARK_K1);
}

/** Set a new mastery effect up the way both games hold it: permanent and out of reach of dispels. */
export function prepareMasteryEffect(effect: GameEffect, creature: Creature){
  effect.setSubTypeUnMasked(GameEffectDurationType.INNATE);
  effect.setCreator(creature);
  return effect;
}
