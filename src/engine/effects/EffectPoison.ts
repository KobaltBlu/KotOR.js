import { damageWord, logPoisoned, sendFeedbackToBoth } from "@engine/combat/combatLog";
import { GameState } from "@engine/runtime/GameState";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { SSFType } from "@core/enums/resource/SSFType";
import { GameEffect } from "@engine/effects/GameEffect";
import { hasImmunityType } from "@engine/effects/hasteSlow";
import { isCreature } from "@engine/module/guards/isCreature";
import type { Creature } from "@engine/module/creature/Creature";
import { isConversationActive } from "@engine/nwscript/startConversation";
import type { SWPoison } from "@engine/rules/SWPoison";

/** Message to both sides when immunity stops some damage; a poison stopped outright counts as 0. */
const FEEDBACK_IMMUNITY = 0x3e;
/** IMMUNITY_TYPE_POISON */
const IMMUNITY_POISON = 2;
/** SAVING_THROW_TYPE_POISON */
const SAVE_TYPE_POISON = 0x0c;
/** VFX_PRO_AFFLICT: played once when the poison takes hold. */
const POISON_VFX = 1003;
/** Damage flag poison hit point damage is dealt as. */
const POISON_DAMAGE_FLAG = 0x2000;

/** Force powers that poison: Affliction and Plague. */
const POISON_POWERS = [7, 38];

/** poison.2da ability columns, in ABILITY_* order. */
const ABILITY_COLUMNS = ['dam_str', 'dam_dex', 'dam_con', 'dam_int', 'dam_wis', 'dam_chr'];

/**
 * EffectPoison class.
 *
 * Both games run a poison the same way: the victim makes a Fortitude save
 * against the poison's DC_SAVE. A pass (or immunity, or already being
 * poisoned) removes the poison and everything linked to it. A failure deals
 * the poison's damage straight away and again every PERIOD seconds, each
 * ability hit lasting until the poison ends, and the poison and its links
 * come off once DURATION seconds have passed.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file EffectPoison.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectPoison extends GameEffect {
  time: number;
  poison: SWPoison;
  /** Set when the poison failed to take hold; it (and its links) go on the next update. */
  pendingRemoval = false;

  constructor(){
    super();
    this.type = GameEffectType.EffectPoison;
    this.time = 0;

    //intList[0] : poison.2da id
    //intList[1] : day the poison took hold
    //intList[2] : time the poison took hold
    //intList[3] : day of the last tick
    //intList[4] : time of the last tick
    //intList[5] : duration (seconds)
    //intList[6] : period (seconds)
    //intList[7] : reserved

    //floatList[0] : next tick number
  }

  initialize(){
    super.initialize();
    this.poison = GameState.SWRuleSet.poisons[this.getPoisionId()];

    return this;
  }

  onApply(){
    if(this.applied)
      return;

    super.onApply();

    const creature = this.object as Creature;
    if(!isCreature(creature) || creature.plot || creature.isDead?.()){
      this.pendingRemoval = true;
      return;
    }

    // A poison restored from a save has already taken hold.
    if(this.getInt(5) > 0){
      this.playVisual();
      return;
    }

    const alreadyPoisoned = (creature.effects || []).some((e) =>
      e !== this && e?.type === GameEffectType.EffectPoison && e.applied && !(e as EffectPoison).pendingRemoval
    );
    if(alreadyPoisoned){
      this.pendingRemoval = true;
      return;
    }

    const creator = this.getCreator();
    const versus = isCreature(creator) ? creator as Creature : undefined;
    if(hasImmunityType(creature, IMMUNITY_POISON, versus)){
      sendFeedbackToBoth(creature, versus, FEEDBACK_IMMUNITY, [creature, 0, damageWord(POISON_DAMAGE_FLAG)]);
      this.pendingRemoval = true;
      return;
    }

    const poison = this.poison;
    if(!poison){
      this.pendingRemoval = true;
      return;
    }

    const timeManager = GameState.module?.timeManager;
    const day = timeManager?.pauseDay ?? 0;
    const time = timeManager?.pauseTime ?? 0;
    this.setInt(1, day);
    this.setInt(2, time);

    const dc = Number(poison.dc_save) || 0;
    if(creature.fortitudeSave(dc, SAVE_TYPE_POISON, versus)){
      if(GameState.GameKey === GameEngineType.TSL && POISON_POWERS.includes(this.getSpellId())) this.showResisted(creature);
      this.pendingRemoval = true;
      return;
    }

    logPoisoned(creature, Number(poison.name) || 0);
    creature.playSoundSet?.(SSFType.POISONED);
    this.setFloat(0, 2);
    this.applyPoisonDamage(1);
    this.setInt(3, day);
    this.setInt(4, time);

    const duration = Number(poison.duration) || 0;
    this.setInt(5, duration);
    this.setDurationType(GameEffectDurationType.TEMPORARY);
    this.setDuration(duration);
    this.setInt(6, Number(poison.period) || 0);
    this.setInt(7, 0);

    this.playVisual();
  }

  update(delta = 0){
    if(!this.object) return;

    if(this.pendingRemoval){
      this.removeWithLinks();
      return;
    }

    const timeManager = GameState.module?.timeManager;
    if(!timeManager) return;

    const sinceStart = timeManager.getMilisecondsElapsed(this.getInt(1), this.getInt(2));
    if(sinceStart > this.getInt(5) * 1000){
      this.removeWithLinks();
      return;
    }

    const sinceTick = timeManager.getMilisecondsElapsed(this.getInt(3), this.getInt(4));
    if(sinceTick > this.getInt(6) * 1000){
      if(isConversationActive()){
        // It does nothing during a conversation, and lasts that much longer.
        this.setInt(5, this.getInt(5) + this.getInt(6));
      }else{
        const tick = this.getFloat(0) || 1;
        this.applyPoisonDamage(tick);
        this.setFloat(0, tick + 1);
      }
      this.setInt(3, timeManager.pauseDay);
      this.setInt(4, timeManager.pauseTime);
    }
  }

  /** The poison ends by its own clock, taking the effects linked to it along. */
  onDurationEnd(){
    this.removeWithLinks();
  }

  private removeWithLinks(){
    this.durationEnded = true;
    const object = this.object;
    if(!object) return;
    if(this.id){
      object.removeEffectsById(this.id);
    }
    if(object.effects?.includes(this)){
      object.removeEffect(this);
    }
  }

  /**
   * One tick of the poison: hit point and Force point damage, and ability
   * damage that grows with each tick and lasts until the poison ends.
   */
  applyPoisonDamage(tick: number){
    const creature = this.object as Creature;
    const poison = this.poison;
    if(!creature || !poison) return;
    const factory = GameState.GameEffectFactory;
    const n = Math.trunc(tick);

    const duration = Number(poison.duration) || 0;
    const period = Number(poison.period) || 0;
    const abilityDuration = duration - (n - 1) * period;

    const damHP = Number(poison.dam_hp) || 0;
    if(damHP > 0){
      const damage = new factory.EffectDamage();
      damage.setCreator(this.getCreator());
      damage.setSpellId(this.getSpellId());
      damage.setDurationType(GameEffectDurationType.INSTANT);
      damage.setInt(Math.round(Math.log2(POISON_DAMAGE_FLAG)), damHP);
      damage.setInt(14, damHP);
      damage.setInt(16, 1000);
      damage.setInt(17, POISON_DAMAGE_FLAG);
      damage.setInt(18, 0);
      damage.initialize();
      creature.addEffect(damage);
    }

    const damFP = Number(poison.dam_fp) || 0;
    if(damFP > 0){
      const damageFP = new factory.EffectDamageForcePoints();
      damageFP.setCreator(this.getCreator());
      damageFP.setSpellId(this.getSpellId());
      damageFP.setDurationType(GameEffectDurationType.INSTANT);
      damageFP.setInt(0, damFP);
      damageFP.initialize();
      creature.addEffect(damageFP);
    }

    if(abilityDuration <= 0) return;
    for(let ability = 0; ability < ABILITY_COLUMNS.length; ability++){
      const amount = Number(poison[ABILITY_COLUMNS[ability]]) || 0;
      if(amount <= 0) continue;
      // The new hit replaces the last one this poison dealt to the same ability.
      for(const effect of (creature.effects || []).slice()){
        if(
          effect?.type === GameEffectType.EffectAbilityDecrease &&
          effect.getSpellId() === this.getSpellId() &&
          effect.getInt(0) === ability
        ){
          creature.removeEffect(effect);
        }
      }
      const decrease = new factory.EffectAbilityDecrease();
      decrease.setCreator(this.getCreator());
      decrease.setSpellId(this.getSpellId());
      decrease.setInt(0, ability);
      decrease.setInt(1, amount * n);
      decrease.setDurationType(GameEffectDurationType.TEMPORARY);
      decrease.setDuration(abilityDuration);
      decrease.setIsExposed(false);
      decrease.initialize();
      creature.addEffect(decrease);
    }
  }

  /** TSL: shaking off a poisoning power looks like resisting it. */
  private showResisted(creature: Creature){
    const resisted = new GameState.GameEffectFactory.EffectForceResisted();
    resisted.setCreator(this.getCreator());
    resisted.setSpellId(this.getSpellId());
    resisted.setObject(0, this.getCreator());
    creature.addEffect(resisted, GameEffectDurationType.INSTANT);
  }

  private playVisual(){
    const vfx = new GameState.GameEffectFactory.EffectVisualEffect();
    vfx.setCreator(this.getCreator());
    vfx.setSpellId(this.getSpellId());
    vfx.setDurationType(GameEffectDurationType.INSTANT);
    vfx.setInt(0, POISON_VFX);
    vfx.initialize();
    this.object.addEffect(vfx);
    vfx.setSkipOnLoad(true);
  }

  getPoisionId(){
    return this.intList[0];
  }

}
