import { CombatFeatType } from "@core/enums/combat/CombatFeatType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";
import type { TalentFeat } from "@engine/talents/TalentFeat";

const MELEE_ATTACK = 0x1104;
const RANGED_ATTACK = 0x1111;

/** The highest rank the creature has of a feat it knows, undefined when it doesn't know it. */
function highestKnownRank(creature: Creature, featId: number): TalentFeat | undefined {
  const feats = GameState.SWRuleSet.feats;
  if(!creature.getHasFeat(featId)) return undefined;
  let feat = feats[featId];
  while(feat && feat.successor > 0 && creature.getHasFeat(feat.successor)) feat = feats[feat.successor];
  return feat;
}

/** A script's order to use a feat: an attack with the best rank known, for feats that are attacks. */
export function useFeatForScript(creature: Creature, featId: number, target: GameObject): void {
  const feat = highestKnownRank(creature, featId);
  if(!feat) return;
  const isAttack = feat.category === MELEE_ATTACK || feat.category === RANGED_ATTACK
    || (GameState.GameKey === GameEngineType.TSL && feat.id === CombatFeatType.SHIELD_BREAKER);
  if(isAttack) creature.attackCreature(target, new GameState.TalentFeat(feat.id));
}
