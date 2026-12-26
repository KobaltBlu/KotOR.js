import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { DiceType } from "@core/enums/combat/DiceType";
import { Dice } from "@core/utility/Dice";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { DamageType } from "@core/enums/combat/DamageType";
import { applyDamageImmunity, applyDamageResistance, reportAbsorptionTo } from "@engine/combat/damageMitigation";
import { planLightsaberThrow, spawnThrownLightsaber } from "@engine/combat/ThrownLightsaber";

import { isCreature } from "@engine/module/guards/isCreature";
import { isGameObject } from "@engine/module/guards/isGameObject";

/** How long the lightsaber is away when spells.2da doesn't say. */
const DEFAULT_THROW_MS = 1940;
/** The power whose cast time sets how long the lightsaber is away. */
const LIGHTSABER_THROW_SPELL = 49;
/** Energy damage, as a flag. */
const ENERGY_DAMAGE_FLAG = 1 << DamageType.ENERGY;
/** Impact VFX. */
const VFX_THROW_IMPACT = 0x1771;

/**
 * EffectLightsaberThrow — the lightsaber flies past up to three targets
 * (object[0..2]) and back to the hand in the time the power is cast. Each
 * target is hurt as the lightsaber reaches it.
 *
 * @file EffectLightsaberThrow.ts
 */
export class EffectLightsaberThrow extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectLightSaberThrow;
  }

  private scheduleApply(target: GameObject, effect: GameEffect, delaySec: number){
    if(!GameState.module || !target) return;
    const future = GameState.module.timeManager.getFutureTimeFromSeconds(Math.max(0, delaySec));
    const event = new GameState.GameEventFactory.EventApplyEffect();
    event.setEffect(effect);
    event.setCaller(this.getCreator() || this.object);
    event.setObject(target);
    event.setDay(future.pauseDay);
    event.setTime(future.pauseTime);
    GameState.module.addEvent(event);
  }

  private getThrowTime(): number {
    return GameState.SWRuleSet?.spells?.[LIGHTSABER_THROW_SPELL]?.casttime || DEFAULT_THROW_MS;
  }

  private makeImpactVfx(thrower: Creature): GameEffect {
    const vfx = new GameState.GameEffectFactory.EffectVisualEffect();
    vfx.setDurationType(GameEffectDurationType.INSTANT);
    vfx.setInt(0, VFX_THROW_IMPACT);
    vfx.setInt(2, 0);
    vfx.setObject(0, thrower);
    vfx.setCreator(thrower);
    return vfx;
  }

  private makeDamage(thrower: Creature, amount: number): GameEffect {
    const dmg = new GameState.GameEffectFactory.EffectDamage();
    dmg.setDurationType(GameEffectDurationType.TEMPORARY);
    dmg.setCreator(thrower);
    dmg.setUnmitigated(DamageType.ENERGY, amount);
    return dmg;
  }

  /** Rolled as the lightsaber leaves the hand; creatures' protections answer then too. */
  private rollDamage(thrower: Creature, target: GameObject): number {
    const dice = Math.floor(thrower.getTotalClassLevel(false) * 0.5);
    const amount = Dice.roll(dice, DiceType.d6, 0);
    if(!isCreature(target)) return amount;
    const report = reportAbsorptionTo(target, thrower);
    const resisted = applyDamageResistance(target, amount, ENERGY_DAMAGE_FLAG, report);
    return applyDamageImmunity(target, resisted, ENERGY_DAMAGE_FLAG, report);
  }

  onApply(){
    if(this.applied) return;
    if(!isCreature(this.object)){
      return;
    }
    const thrower = this.object as Creature;
    if(!thrower.equipment?.RIGHTHAND){
      return;
    }

    super.onApply();
    thrower.throwingLightsaber = true;

    const targets: GameObject[] = [];
    for(let i = 0; i < 3; i++){
      const o = this.getObject(i);
      if(isGameObject(o) &&
         o.id !== GameObjectConstant.OBJECT_INVALID){
        targets.push(o);
      }
    }
    if(!targets.length) return;

    const throwMs = this.getThrowTime();
    const legs = planLightsaberThrow(thrower, targets, throwMs);
    const length = legs.reduce((sum, leg) => sum + leg.from.position.distanceTo(leg.to.position), 0);
    thrower.lightsaberThrowRate = (length / throwMs) * 2000.0;
    spawnThrownLightsaber(thrower, thrower.equipment.RIGHTHAND, legs);

    for(const leg of legs){
      if(leg.to === thrower) continue;
      const arrival = (leg.startMs + leg.durationMs) / 1000;
      const amount = this.rollDamage(thrower, leg.to);
      if(amount > 0) this.scheduleApply(leg.to, this.makeDamage(thrower, amount), arrival);
      this.scheduleApply(leg.to, this.makeImpactVfx(thrower), arrival);
    }
  }

  onRemove(){
    super.onRemove();
    if(!isCreature(this.object)) return;
    (this.object as Creature).throwingLightsaber = false;
  }
}
