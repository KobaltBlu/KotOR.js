import type { Creature } from "@engine/module/creature/Creature";
import { companionFeatLevel } from "@engine/rules/grantedFeats";
import { grantedForcePowers } from "@engine/rules/levelUp";
import { GameState } from "@engine/runtime/GameState";
import { TalentFeat, TalentSpell } from "@engine/talents";

/** What scripts gave a character on top of their levels. They keep it when they start over. */
export interface StoryGifts {
  feats: number[];
  powers: number[];
  skills: number[];
}

const powersOf = (creature: Creature): number[] => creature.classes.flatMap((cls) => cls.spells.map((spell) => spell.id));

/** Feats that come with a character's classes and levels, without a pick. */
export function isGrantedFeat(creature: Creature, featId: number): boolean {
  const feat = GameState.SWRuleSet.feats[featId];
  if(!feat) return false;
  if(creature.classes.some((cls) => cls.getFeatStatus(feat) === 3)) return true;
  return companionFeatLevel(feat, creature.getTag()) > 0;
}

/** Powers that come with a character's classes and levels, without a pick. */
export function grantedPowers(creature: Creature): Set<number> {
  const powers = new Set<number>();
  const reached: { id: number; level: number }[] = [];
  for(const { id, level } of creature.classes){
    const cls = { id, level: 0 };
    reached.push(cls);
    while(cls.level < level){
      cls.level++;
      for(const power of grantedForcePowers(reached)) powers.add(power);
    }
  }
  return powers;
}

export function giftsOf(creature: Creature): StoryGifts {
  const { levelStats } = creature;
  const picked = new Set(levelStats.flatMap((level) => level.feats));
  const learned = new Set([...levelStats.flatMap((level) => level.spellsAdded), ...grantedPowers(creature)]);
  return {
    feats: creature.feats.map((feat) => feat.id).filter((id) => !picked.has(id) && !isGrantedFeat(creature, id)),
    powers: powersOf(creature).filter((id) => !learned.has(id)),
    skills: creature.skills.map((skill, i) => Math.max(0, skill.rank - levelStats.reduce((sum, level) => sum + (level.skillRankChanges[i] | 0), 0))),
  };
}

export function giveGifts(creature: Creature, { feats, powers, skills }: StoryGifts): void {
  for(const id of feats) if(!creature.getHasFeat(id)) creature.addFeat(new TalentFeat(id));
  const cls = creature.classes.findLast((c) => c.isJedi());
  for(const id of powers) if(cls && !creature.getHasSpell(id)) cls.addSpell(new TalentSpell(id));
  skills.forEach((ranks, i) => { creature.skills[i].rank += ranks; });
}
