import { CreatureType } from "@core/enums/nwscript/CreatureType";
import { ReputationType } from "@core/enums/nwscript/ReputationType";
import { PerceptionMask } from "@engine/enums/engine/PerceptionMask";
import { FactionManager } from "@engine/managers/FactionManager";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";

/**
 * The CREATURE_TYPE_* criteria of GetNearestCreature and
 * GetNearestCreatureToLocation, which both games judge the same way.
 *
 * @file nearestCreature.ts
 */

const FRIENDLY_REPUTATION = 90;
const HOSTILE_REPUTATION = 10;
/** Criterion type or value meaning "not used". */
const UNUSED = -1;

/** PERCEPTION_*: what the source knows of the creature. */
const enum Perceived {
  SEEN_AND_HEARD = 0,
  NOT_SEEN_AND_NOT_HEARD = 1,
  HEARD_AND_NOT_SEEN = 2,
  SEEN_AND_NOT_HEARD = 3,
  NOT_HEARD = 4,
  HEARD = 5,
  NOT_SEEN = 6,
  SEEN = 7,
}

export type NearestCriterion = [type: number, value: number];

function matchesReputation(creature: Creature, source: GameObject, wanted: number): boolean | undefined {
  const reputation = FactionManager.GetReputation(creature, source);
  const friendly = reputation >= FRIENDLY_REPUTATION;
  const hostile = reputation <= HOSTILE_REPUTATION;
  switch(wanted){
    case ReputationType.FRIEND: return friendly;
    case ReputationType.ENEMY: return hostile;
    case ReputationType.NEUTRAL: return !friendly && !hostile;
  }
  return undefined;
}

/** Somebody the source has never noticed counts as neither seen nor heard. */
function matchesPerception(creature: Creature, source: GameObject, wanted: number): boolean {
  const known = (source as Creature).perceptionList?.find((entry) => entry.object === creature)?.data ?? 0;
  const seen = !!(known & PerceptionMask.SEEN);
  const heard = !!(known & PerceptionMask.HEARD);
  switch(wanted){
    case Perceived.SEEN_AND_HEARD: return seen && heard;
    case Perceived.NOT_SEEN_AND_NOT_HEARD: return !seen && !heard;
    case Perceived.HEARD_AND_NOT_SEEN: return heard && !seen;
    case Perceived.SEEN_AND_NOT_HEARD: return seen && !heard;
    case Perceived.NOT_HEARD: return !heard;
    case Perceived.HEARD: return heard;
    case Perceived.NOT_SEEN: return !seen;
    case Perceived.SEEN: return seen;
  }
  return true;
}

function hasSpellEffect(creature: Creature, spellId: number): boolean {
  return creature.effects.some((effect) => effect.getSpellId() === spellId);
}

/** One criterion's answer; undefined when it has nothing to say. */
function judge(
  creature: Creature, source: GameObject | undefined, type: number, value: number, first: boolean
): boolean | undefined {
  switch(type){
    case CreatureType.RACIAL_TYPE:
      if(first){
        // The row count itself stands for "any race", one past it for "none".
        const raceCount = GameState.SWRuleSet.racialTypeCount;
        if(value === raceCount) return true;
        if(value === raceCount + 1) return false;
      }
      return creature.getRace() === value;
    case CreatureType.PLAYER_CHAR:
      return (creature.isPC ? 1 : 0) === value;
    case CreatureType.CLASS:
      return creature.classes.some((cls) => cls.id === value);
    case CreatureType.REPUTATION:
      return source ? matchesReputation(creature, source, value) : undefined;
    case CreatureType.IS_ALIVE:
      // The dead never qualify anyway, so this one decides nothing: it keeps
      // an earlier match and, asked for first, finds nobody.
      return undefined;
    case CreatureType.HAS_SPELL_EFFECT:
      return hasSpellEffect(creature, value);
    case CreatureType.DOES_NOT_HAVE_SPELL_EFFECT:
      return !hasSpellEffect(creature, value);
    case CreatureType.PERCEPTION:
      return isCreature(source) ? matchesPerception(creature, source, value) : undefined;
  }
  return false;
}

/**
 * Judge up to three criteria in order and stop at the first that fails. Unused
 * ones are skipped, and at least one has to match: no criteria, no creature.
 */
export function matchesNearestCriteria(
  creature: Creature, source: GameObject | undefined, criteria: NearestCriterion[]
): boolean {
  let matched = false;
  for(let i = 0; i < criteria.length; i++){
    // Scripts pass -1 signed or unsigned.
    const type = criteria[i][0] | 0;
    const value = criteria[i][1] | 0;
    if(type === UNUSED || value === UNUSED) continue;
    matched = judge(creature, source, type, value, i === 0) ?? matched;
    if(!matched) return false;
  }
  return matched && !creature.isDead();
}
