import { isLinkImmune } from "@engine/effects/linkImmunity";
import { sendFeedbackToBoth } from "@engine/combat/combatLog";
import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import type { Creature } from "@engine/module/creature/Creature";
import {
  applySetAIStateChild,
  getActiveSetStateType,
  isSetStateImmune,
  rebalanceSetState,
  SET_STATE_OUTER_AI_STATE_MASK,
} from "@engine/effects/setStateEffect";

import { isCreature } from "@engine/module/guards/isCreature";

/** Message for a creature that is immune to a state. */
const SET_STATE_IMMUNE_FEEDBACK: Readonly<Record<number, number>> = {
  1: 0x89, 2: 0x80, 4: 0x8a, 5: 0x82, 6: 0x87, 8: 0xe3, 14: 0x81, 18: 0x84,
};

/**
 * EffectSetState — outer type 0x08 (onApply / onRemove).
 * int[0] = GameEffectSetStateType; int[1] != 0 → cutscene
 * (skip stun / paralyze / horror immunities).
 *
 * @file EffectSetState.ts
 */
export class EffectSetState extends GameEffect {
  private aiStateChild?: GameEffect;

  constructor(){
    super();
    this.type = GameEffectType.EffectSetState;
  }

  onApply(){
    if(this.applied)
      return;

    if(!isCreature(this.object)){
      return;
    }
    const creature = this.object as Creature;
    if(creature.isDead?.()){
      return;
    }

    const state = this.getInt(0) | 0;
    const ignoreImmunity = (this.getInt(1) | 0) !== 0;
    const versus = this.getCreator() as Creature | undefined;
    const versusCreature = isCreature(versus)
      ? versus
      : undefined;

    if(!ignoreImmunity && isLinkImmune(creature, this)) return;
    if(isSetStateImmune(creature, state, ignoreImmunity, versusCreature)){
      const feedback = SET_STATE_IMMUNE_FEEDBACK[state];
      if(feedback) sendFeedbackToBoth(creature, versusCreature, feedback, [creature]);
      return;
    }

    super.onApply();
    this.aiStateChild = applySetAIStateChild(creature, this, SET_STATE_OUTER_AI_STATE_MASK);
    rebalanceSetState(creature, this);
  }

  onRemove(){
    super.onRemove();
    if(this.aiStateChild){
      this.object?.removeEffect?.(this.aiStateChild);
      this.aiStateChild = undefined;
    }
    if(isCreature(this.object)){
      const creature = this.object as Creature;
      creature.setCommadable?.(1);
      rebalanceSetState(creature);
      if(getActiveSetStateType(creature) > 0) creature.setCommadable?.(0);
    }
  }
}
