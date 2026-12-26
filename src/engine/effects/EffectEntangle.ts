import { GameEffect } from "@engine/effects/GameEffect";
import { sendFeedbackToBoth } from "@engine/combat/combatLog";
import { hasImmunityType } from "@engine/effects/hasteSlow";
import { applyChild, applySetAIStateChild } from "@engine/effects/setStateEffect";
import { AI_STATE_MOVE } from "@engine/module/creature/aiState";
import { isCreature } from "@engine/module/guards/isCreature";
import { GameState } from "@engine/runtime/GameState";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

const ENTANGLE_IMMUNITY = 10;
const FEEDBACK_ENTANGLE_IMMUNE = 0x90;
const ATTACK_PENALTY = 2;
const DEXTERITY = 1;
const DEXTERITY_PENALTY = 4;

/**
 * EffectEntangle class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectEntangle.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectEntangle extends GameEffect {
  private parts: GameEffect[] = [];

  constructor(){
    super();
    this.type = GameEffectType.EffectEntangle;
  }

  onApply(){
    if(this.applied)
      return;

    const creature = this.object;
    if(!isCreature(creature)) return;
    const creator = this.getCreator();
    const versus = isCreature(creator) ? creator : undefined;
    if(hasImmunityType(creature, ENTANGLE_IMMUNITY, versus)){
      sendFeedbackToBoth(creature, versus, FEEDBACK_ENTANGLE_IMMUNE, [creature]);
      return this.refuse();
    }
    if(creature.plot) return this.refuse();

    super.onApply();
    creature.clearAllActions(true);

    const { EffectAttackDecrease, EffectAbilityDecrease } = GameState.GameEffectFactory;
    const attack = new EffectAttackDecrease();
    attack.setInt(0, ATTACK_PENALTY);
    attack.setInt(1, 0);
    attack.setInt(2, GameState.SWRuleSet.racialTypeCount);
    const dexterity = new EffectAbilityDecrease();
    dexterity.setInt(0, DEXTERITY);
    dexterity.setInt(1, DEXTERITY_PENALTY);
    this.parts = [applyChild(creature, this, attack), applyChild(creature, this, dexterity)];
    const held = applySetAIStateChild(creature, this, 0xffff & ~AI_STATE_MOVE);
    if(held) this.parts.push(held);
  }

  onRemove(){
    super.onRemove();
    const parts = this.parts;
    this.parts = [];
    for(const part of parts) this.object?.removeEffect(part);
  }

}
