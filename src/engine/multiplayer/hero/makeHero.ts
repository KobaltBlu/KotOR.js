import type { GFFObject } from "@core/resource/GFFObject";
import { charGenClasses } from "@engine/games/CharGenClasses";
import type { Creature } from "@engine/module/creature/Creature";
import type { PlayerCharacter } from "@engine/module/PlayerCharacter";
import { describeHero } from "@engine/multiplayer/hero/describeHero";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import type { HeroChoices } from "@engine/multiplayer/wire/messages";
import { costToIncreaseAbility } from "@engine/rules/abilityPoints";
import { buildCharGenPortraitList } from "@engine/rules/chargenAppearance";
import { featPicksFit, featPickSlots, featRequirementsMet } from "@engine/rules/featChoice";
import { getBonusFeatPicksForLevel, getFeatPicksForLevel } from "@engine/rules/levelUp";
import { getMaxSkillRank, getSkillPointCost, getSkillPointsForLevel, isSkillBlockedForCreature } from "@engine/rules/skillPoints";
import { GameState } from "@engine/runtime/GameState";
import { TalentFeat } from "@engine/talents";

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
const LOWEST_ABILITY = 8;
const HIGHEST_ABILITY = 18;
const ABILITY_POINTS = 30;
/** The class screen lists the men first. */
const FIRST_WOMAN = 3;

const refuse = (why: string): never => { throw new OrderRefused(why); };

/** What was picked for a character on the creation screens, starting from this place on the class screen. */
export function choicesOf(slot: number, creature: Creature): HeroChoices {
  return {
    slot, portrait: creature.portraitId, name: creature.getName(),
    abilities: ABILITIES.map((ability) => creature[ability]),
    skills: creature.skills.map((skill) => skill.rank | 0),
    feats: creature.feats.map((feat) => feat.id),
  };
}

function abilityCost(score: number): number {
  let cost = 0;
  for(let i = LOWEST_ABILITY; i < score; i++) cost += costToIncreaseAbility(i);
  return cost;
}

function takeAbilities(hero: Creature, scores: number[]): void {
  if(scores.length !== ABILITIES.length || scores.some((s) => s < LOWEST_ABILITY || s > HIGHEST_ABILITY)) refuse('Those abilities are out of range');
  const isRecommended = ABILITIES.every((ability, i) => scores[i] === Number(hero.classes[0][ability]));
  if(!isRecommended && scores.reduce((sum, s) => sum + abilityCost(s), 0) > ABILITY_POINTS) refuse('Too many ability points were spent');
  ABILITIES.forEach((ability, i) => { hero[ability] = scores[i]; });
}

function takeSkills(hero: Creature, ranks: number[]): void {
  let points = getSkillPointsForLevel(hero, GameState.GameKey, 1);
  ranks.forEach((rank, skill) => {
    if(!rank) return;
    const cost = getSkillPointCost(hero, skill, true);
    if(cost <= 0 || isSkillBlockedForCreature(hero, skill) || rank > getMaxSkillRank(hero, skill, 1)) refuse('That skill can\'t be raised so far');
    hero.skills[skill].rank = rank;
    points -= cost * rank;
  });
  if(points < 0) refuse('Too many skill points were spent');
  hero.skillPoints = points;
}

function takeFeats(hero: Creature, feats: number[]): void {
  const { LevelUpManager, SWRuleSet } = GameState;
  const [cls] = hero.classes;
  const picks = [...new Set(feats)].filter((id) => !hero.getHasFeat(id));
  const slots = picks.map((id) => featPickSlots(SWRuleSet.feats[id] && cls.getFeatStatus(SWRuleSet.feats[id])));
  if(!featPicksFit(slots, getFeatPicksForLevel(cls, 1), getBonusFeatPicksForLevel(cls, 1))) refuse('Too many feats were taken');
  for(const id of picks){
    if(!featRequirementsMet(SWRuleSet.feats[id], LevelUpManager.featChooser(hero, null, picks))) refuse('That feat can\'t be taken');
  }
  for(const id of picks) hero.addFeat(new TalentFeat(id));
}

/** A level 1 character with a guest's choices, each checked as the creation screens would. */
export function makeHero(choices: HeroChoices, experience = 0): GFFObject {
  const { CharGenManager, PartyManager, SWRuleSet } = GameState;
  const { slot, portrait } = choices;
  const classId = charGenClasses()[slot]?.id ?? refuse('There is no such class');
  const look = buildCharGenPortraitList(SWRuleSet.portraits, classId, slot < FIRST_WOMAN ? 0 : 1).find((p) => p.portraitId === portrait);
  // The game reads <...> in its text as a token to fill in.
  const name = choices.name.replace(/[<>]/g, '').trim();
  if(!look) return refuse('That portrait can\'t be chosen');
  if(!name) return refuse('The character needs a name');

  // A plain creature: saving a player character would replace the host's.
  const hero = new GameState.Module.Area.Creature(CharGenManager.GetPlayerTemplate(slot)) as PlayerCharacter;
  hero.load();
  try{
    CharGenManager.applyPortraitAppearance(hero, look.appearanceId, look.portraitId);
    CharGenManager.nameCreature(hero, name);
    takeAbilities(hero, choices.abilities);
    CharGenManager.applyClassSavingThrows(hero, hero.classes[0]);
    CharGenManager.applyGrantedFeats(hero, hero.classes[0]);
    takeSkills(hero, choices.skills);
    takeFeats(hero, choices.feats);
    CharGenManager.seedInitialLevelStat(hero);
    // Someone who joins later has their levels to catch up on ready to take.
    hero.experience = experience;
    return PartyManager.TemplateWithoutObjectIds(describeHero(hero));
  }finally{
    hero.destroy();
  }
}
