import type { GFFObject } from "@core/resource/GFFObject";
import { CreatureClass } from "@engine/combat/CreatureClass";
import type { Creature } from "@engine/module/creature/Creature";
import { ABILITIES, abilityCost, ABILITY_POINTS, takeAbilities, takeFeats, takeSkills } from "@engine/multiplayer/hero/makeHero";
import { JEDI_PATHS } from "@engine/multiplayer/hero/jediTraining";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import { raiseLevel } from "@engine/multiplayer/orders/raiseLevel";
import type { RespecChoices } from "@engine/multiplayer/orders/workOrders";
import { giftsOf, giveGifts } from "@engine/multiplayer/respec/storyGifts";
import { charGenClasses } from "@engine/games/CharGenClasses";
import { GameState } from "@engine/runtime/GameState";

/** How many levels a character has in each class, in the order they took them. */
export type LevelPlan = { id: number; level: number }[];

const LOWEST_ABILITY = 8;

export const levelsOf = (creature: Creature): number => creature.classes.reduce((sum, cls) => sum + cls.level, 0);

/** The classes a player can start in. */
export const startingClasses = (): number[] => [...new Set(Object.values(charGenClasses()).map(({ id }) => id))];

export const isJediPath = (classId: number | undefined): boolean => JEDI_PATHS.some((path) => path.classId === classId);

/** Why this player's character can't start over; empty when they can. */
export function respecObstacle(creature: Creature | undefined): string {
  if(!creature || creature.isDead()) return 'Your character can\'t start over now';
  if(levelsOf(creature) < 2) return 'Your character has no levels to take again yet';
  if(creature.levelStats.length !== levelsOf(creature)) return 'The history of your character\'s levels is incomplete, so they can\'t start over';
  return '';
}

/** A character read from a file, out of the game: nothing that happens to it is seen. */
export function readCopy(file: GFFObject): Creature {
  const data = GameState.PartyManager.TemplateWithoutObjectIds(file);
  const copy = new GameState.Module.Area.Creature(data) as Creature;
  copy.load();
  // Its levels are not the story's business.
  copy.playerCreated = false;
  return copy;
}

/** The ability points a character was made with, and what the story added to their abilities since. */
export function abilityPointsOf(creature: Creature): number {
  const raised = creature.levelStats.map((level) => level.attributeIndex);
  const cost = ABILITIES.reduce((sum, ability, i) => sum + abilityCost(creature[ability] - raised.filter((r) => r === i).length), 0);
  return Math.max(ABILITY_POINTS, cost);
}

/** Turns a copy back into a character of level 1 with everything still to choose. */
export function clearLevels(copy: Creature, classId: number): void {
  if(!startingClasses().includes(classId)) throw new OrderRefused('There is no such class');
  const cls = new CreatureClass(classId);
  cls.level = 1;
  copy.classes = [cls];
  copy.feats = [];
  copy.levelStats = [];
  copy.skillPoints = 0;
  for(const skill of copy.skills) skill.rank = 0;
  for(const ability of ABILITIES) copy[ability] = LOWEST_ABILITY;
  copy.isPlayer = true;
}

/** The levels a new build gets: as many in each class as before, the first of them in `classId`. */
export function planLevels(creature: Creature, classId: number, path: number): LevelPlan {
  return creature.classes.map(({ id, level }, i) => {
    if(!i) return { id: classId, level };
    // A Jedi stays one, on any of the three paths.
    return { id: isJediPath(id) && isJediPath(path) ? path : id, level };
  });
}

/** Readies a copy for its next level, in the class it is due in. False when it has all of them. */
export function readyForLevel(copy: Creature, plan: LevelPlan): boolean {
  for(const [i, { id, level }] of plan.entries()){
    if(!copy.classes[i]){
      const cls = new CreatureClass(id);
      cls.level = 0;
      copy.classes.push(cls);
    }
    if(copy.classes[i].level < level) return true;
  }
  return false;
}

export function takeLevels(copy: Creature, plan: LevelPlan, levels: RespecChoices['levels']): void {
  for(const choices of levels){
    if(!readyForLevel(copy, plan)) throw new OrderRefused('Those are too many levels');
    raiseLevel(copy, choices);
  }
  if(readyForLevel(copy, plan)) throw new OrderRefused('Some levels are missing');
}

/** Gives a character of the game what its copy has. */
export function becomeLike(creature: Creature, copy: Creature): void {
  for(const ability of ABILITIES) creature[ability] = copy[ability];
  for(const [i, skill] of creature.skills.entries()) skill.rank = copy.skills[i].rank;
  const { classes, feats, levelStats, hitPoints, forcePoints, skillPoints } = copy;
  Object.assign(creature, { classes, feats, levelStats, hitPoints, forcePoints, skillPoints });
  creature.setHP(creature.getMaxHP());
  creature.setFP(creature.getMaxFP());
  creature.updateAlignmentMastery();
}

/** Builds a player's character anew from their choices, each checked as the game's screens would. */
export function rebuildHero(creature: Creature, file: GFFObject, choices: RespecChoices): void {
  const why = respecObstacle(creature);
  if(why) throw new OrderRefused(why);
  const { classId, path } = choices;
  const copy = readCopy(file);
  try{
    clearLevels(copy, classId);
    takeAbilities(copy, choices.abilities, abilityPointsOf(creature));
    GameState.CharGenManager.applyGrantedFeats(copy as never, copy.classes[0]);
    takeSkills(copy, choices.skills);
    takeFeats(copy, choices.feats);
    GameState.CharGenManager.seedInitialLevelStat(copy as never);
    takeLevels(copy, planLevels(creature, classId, path), choices.levels);
    giveGifts(copy, giftsOf(creature));
    becomeLike(creature, copy);
  }finally{
    copy.destroy();
  }
}
