import { sendFeedbackToBoth } from "@engine/combat/combatLog";
import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import { GameEffectSubType } from "@core/enums/effects/GameEffectSubType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import { hasImmunityType } from "@engine/effects/hasteSlow";
import { IMMUNITY_KNOCKDOWN } from "@engine/effects/setStateEffect";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { Vector3 } from "@math";

import { isCreature } from "@engine/module/guards/isCreature";

/** The pose for a fall: away from an attacker in front of the creature, or not. */
export function knockdownPose(creature: Creature, attacker?: Creature): ModuleCreatureAnimState {
  if(!attacker) return ModuleCreatureAnimState.KNOCKED_DOWN2;
  const toAttacker = attacker.position.clone().sub(creature.position).normalize();
  const facing = creature.getFacingVector?.() || new Vector3(
    Math.cos(creature.facing + Math.PI / 2),
    Math.sin(creature.facing + Math.PI / 2),
    0
  );
  return toAttacker.dot(facing) < 0.707
    ? ModuleCreatureAnimState.KNOCKED_DOWN
    : ModuleCreatureAnimState.KNOCKED_DOWN2;
}

/**
 * EffectKnockdown — onApply.
 * Immunity 0x1C; pause combat; play fall anim. TSL also applies the knockdown
 * state; K1 only stops the creature from taking orders until it is up.
 *
 * @file EffectKnockdown.ts
 */
export class EffectKnockdown extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectKnockdown;
  }

  onApply(){
    if(this.applied)
      return;

    if(!isCreature(this.object)){
      return;
    }
    const creature = this.object as Creature;

    if(creature.plot || creature.isDead?.()){
      return;
    }
    const creator = this.getCreator();
    const attacker = isCreature(creator) ? creator as Creature : undefined;
    if(hasImmunityType(creature, IMMUNITY_KNOCKDOWN, attacker)){
      sendFeedbackToBoth(creature, attacker, 0x81, [creature]);
      return;
    }
    // skip if already in knockdown SetState 0x0E
    if(creature.hasSetState?.(GameEffectSetStateType.KNOCKDOWN)){
      return;
    }

    super.onApply();

    const round = creature.combatRound;
    if(round){
      round.infinitePause = true;
      round.pauseRound(this.getCreator() || creature, 0);
    }

    creature.setAnimationState?.(knockdownPose(creature, attacker));

    if(GameState.GameKey != GameEngineType.TSL){
      creature.setCommadable?.(0);
      return;
    }

    // apply SetState type 8, int0=0x0E (companion hold)
    const setState = new GameState.GameEffectFactory.EffectSetState();
    setState.setCreator(this.getCreator() || this.creator);
    setState.setSpellId(this.getSpellId());
    setState.setDurationType(this.getDurationType());
    setState.setDuration(this.duration);
    setState.setExpireDay(this.expireDay);
    setState.setExpireTime(this.expireTime);
    setState.setSubType(GameEffectSubType.MAGICAL);
    setState.setSkipOnLoad(true);
    setState.setInt(0, GameEffectSetStateType.KNOCKDOWN);
    creature.addEffect(setState, setState.getDurationType(), setState.duration);
  }

  onRemove(){
    super.onRemove();
    if(!isCreature(this.object)){
      return;
    }
    const creature = this.object as Creature;
    if(GameState.GameKey != GameEngineType.TSL) creature.setCommadable?.(1);
    const round = creature.combatRound;
    if(round){
      round.infinitePause = false;
      round.unpauseRound(this.getCreator() || creature);
    }
    if(!creature.isDead?.()){
      creature.setAnimationState?.(ModuleCreatureAnimState.READY);
    }
  }
}
