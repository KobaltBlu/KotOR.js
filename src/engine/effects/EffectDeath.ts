import { GameEffect } from "@engine/effects/GameEffect";
import { clearAIStateMask } from "@engine/module/creature/aiState";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { SSFType } from "@core/enums/resource/SSFType";
import { GameEffectSubType } from "@core/enums/effects/GameEffectSubType";
import { sendFeedbackToBoth } from "@engine/combat/combatLog";
import { hasImmunityType } from "@engine/effects/hasteSlow";
import type { Creature } from "@engine/module/creature/Creature";

import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";

/** IMMUNITY_TYPE_DEATH */
const IMMUNITY_DEATH = 0x20;
/** Message sent to both sides when immunity to death saves the target. */
const FEEDBACK_DEATH_IMMUNE = 0x7f;

/**
 * EffectDeath class.
 *
 * onApply:
 * plot → ignore; Min1HP → clamp to 1; else SetCurrentHitPoints(-11) + death pipeline.
 *
 * @file EffectDeath.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectDeath extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectDeath;

    //intList[0] : isSpectacularDeath
    //intList[2] : the body stays and the kill earns no experience (TSL)
  }

  onApply(){
    if(this.applied)
      return;

    super.onApply();

    if(!this.object) return;

    // onApply plot / Min1HP early-outs
    if((this.object as Creature).plot){
      return;
    }
    if(this.object.min1HP){
      this.object.setHP(1);
      return;
    }

    if(isCreature(this.object) && this.stoppedByImmunity(this.object as Creature)){
      this.refuse();
      return;
    }

    // A creature that is already down keeps its first killer.
    if(!isCreature(this.object) || !(this.object as Creature).deathStarted){
      this.object.combatData.lastKiller = this.getCreator();
    }

    if(isCreature(this.object)) clearAIStateMask(this.object as Creature);

    // Absolute HP — Creature.setHP must invert the same formula as getHP
    // (beast/wookiee subrace uses hitPoints+currentHitPoints).
    this.object.setHP(-11);
    if(isCreature(this.object)) this.object.temporaryHitPoints = 0;

    if(
      isCreature(this.object) &&
      this.object.isDead() &&
      !(this.object as Creature).deathStarted
    ){
      // Kick the same deathStarted path Creature.update uses so OnDeath /
      // corpse schedule run even if the next update is skipped (dialog, etc.).
      const creature = this.object as Creature;
      creature.deathAnimationPlayed = false;
      creature.deathStarted = true;
      creature.clearAllActions();
      creature.onDeath(!!this.getInt(2));
      creature.playAppearanceDeathVFX?.();
      creature.playSoundSet?.(SSFType.DEAD);
      creature.resetOverlayAnimationState?.();
    }else if(isPlaceable(this.object) || isDoor(this.object)){
      this.object.applyDeath();
    }
  }

  /** Immunity to death stops the killing powers, though the target drops what it was doing. */
  private stoppedByImmunity(creature: Creature): boolean {
    if(creature.deathStarted || this.getSubType() !== GameEffectSubType.MAGICAL || this.getSpellId() === -1) return false;
    const creator = this.getCreator();
    const versus = isCreature(creator) ? creator as Creature : undefined;
    if(!hasImmunityType(creature, IMMUNITY_DEATH, versus)) return false;
    creature.clearAllActions?.();
    sendFeedbackToBoth(creature, versus, FEEDBACK_DEATH_IMMUNE, [creature]);
    return true;
  }

  isSpeactacular(){
    return this.getInt(0);
  }

}
