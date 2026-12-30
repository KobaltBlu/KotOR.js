import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import type { Creature } from "@engine/module/creature/Creature";
import { ABILITIES } from "@engine/multiplayer/hero/makeHero";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import type { RespecChoices } from "@engine/multiplayer/orders/workOrders";
import { becomeLike, levelsOf, readCopy, takeLevels } from "@engine/multiplayer/respec/startOver";
import type { LevelPlan } from "@engine/multiplayer/respec/startOver";
import { grantedPowers, isGrantedFeat } from "@engine/multiplayer/respec/storyGifts";
import { getPowerPicksForLevel, getTotalFeatPicksForLevel, shouldOfferAbilityBump } from "@engine/rules/levelUp";
import { GameState } from "@engine/runtime/GameState";

/** The template each companion joins with, by number. A companion who isn't listed can't start over. */
const templates = new Map<number, string>();

/** Takes in the mods' lists. Each line is `<number> <template>`; the rest of a line after // is a remark. */
export function setCompanionTemplates(lists: readonly string[]): void {
  templates.clear();
  for(const line of lists.flatMap((list) => list.split(/\r?\n/))){
    const words = line.replace(/\/\/.*/, '').trim().split(/\s+/);
    if(!words[0]) continue;
    if(words.length === 2 && /^\d+$/.test(words[0])) templates.set(Number(words[0]), words[1].toLowerCase());
    else console.warn('This line in a list of companions makes no sense:', line);
  }
}

const sum = (numbers: number[]): number => numbers.reduce((total, n) => total + n, 0);
const picksIn = (creature: Creature, start: Creature, count: (cls: Creature['classes'][number], level: number) => number): number =>
  sum(creature.classes.map((cls, i) => {
    let picks = 0;
    for(let level = (start.classes[i]?.level ?? 0) + 1; level <= cls.level; level++) picks += count(cls, level);
    return picks;
  }));

/** Whether all that sets a companion apart from who they were when they joined is their levels. Saves don't say where the rest came from. */
export function differsByLevelsOnly(creature: Creature, start: Creature): boolean {
  if(start.classes.some((cls, i) => creature.classes[i]?.id !== cls.id || creature.classes[i].level < cls.level)) return false;
  const [now, then] = [creature, start].map((c) => sum(ABILITIES.map((ability) => c[ability])));
  let raises = 0;
  for(let level = levelsOf(start) + 1; level <= levelsOf(creature); level++) if(shouldOfferAbilityBump(level)) raises++;
  if(now !== then + raises) return false;
  const feats = creature.feats.filter(({ id }) => !start.getHasFeat(id) && !isGrantedFeat(creature, id));
  if(feats.length > picksIn(creature, start, getTotalFeatPicksForLevel)) return false;
  const granted = grantedPowers(creature);
  const powers = creature.classes.flatMap((cls) => cls.spells).filter(({ id }) => !start.getHasSpell(id) && !granted.has(id));
  return powers.length <= picksIn(creature, start, getPowerPicksForLevel);
}

export interface RestartingCompanion {
  npcId: number;
  name: string;
  /** Who they were when they joined, with the experience they have now. */
  start: Creature;
  plan: LevelPlan;
}

function currentOf(npcId: number): Creature | undefined {
  const { PartyManager } = GameState;
  const { template } = PartyManager.NPCS[npcId] ?? {};
  return PartyManager.GetLiveNPCObject(npcId) ?? (template ? readCopy(template) : undefined);
}

const isLive = (npcId: number, creature: Creature): boolean => GameState.PartyManager.GetLiveNPCObject(npcId) === creature;

/** A companion as they joined, ready to take their levels again; undefined when they can't. */
export function companionStart(npcId: number): RestartingCompanion | undefined {
  const { PartyManager } = GameState;
  const name = templates.get(npcId);
  const file = name && PartyManager.IsAvailable(npcId) ? ResourceLoader.loadCachedResource(ResourceTypes.utc, name) : undefined;
  const creature = file && currentOf(npcId);
  if(!file || !creature) return undefined;
  const start = readCopy(new GFFObject(file));
  start.experience = creature.experience;
  const canRestart = levelsOf(creature) > levelsOf(start) && differsByLevelsOnly(creature, start);
  const found = { npcId, name: creature.getName(), start, plan: creature.classes.map(({ id, level }) => ({ id, level })) };
  if(!isLive(npcId, creature)) creature.destroy();
  if(canRestart) return found;
  start.destroy();
  return undefined;
}

export function restartableCompanions(): RestartingCompanion[] {
  return [...templates.keys()].map(companionStart).filter((c): c is RestartingCompanion => !!c);
}

/** Has a companion take their levels again, from who they were when they joined. */
export function rebuildCompanion(npcId: number, levels: RespecChoices['levels']): void {
  const { PartyManager } = GameState;
  const found = companionStart(npcId);
  const creature = found && currentOf(npcId);
  if(!found || !creature) throw new OrderRefused('That companion can\'t start over');
  try{
    takeLevels(found.start, found.plan, levels);
    becomeLike(creature, found.start);
    const saved = creature.save();
    PartyManager.NPCS[npcId].template = saved;
    void PartyManager.ExportPartyMemberTemplate(npcId, saved);
  }finally{
    found.start.destroy();
    if(!isLive(npcId, creature)) creature.destroy();
  }
}
