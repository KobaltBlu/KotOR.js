import { DiceType } from '@core/enums/combat/DiceType';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { TwoDAManager } from '@core/managers/TwoDAManager';
import { Dice } from '@core/utility/Dice';
import { logForceResisted } from '@engine/combat/combatLog';
import type { EffectLink } from '@engine/effects';
import { getForceResistanceBonus } from '@engine/effects/effectBonuses';
import { getEffectTypeConstant } from '@engine/effects/effectTypeConstant';
import type { GameEffect } from '@engine/effects/GameEffect';
import type { GameObject } from '@engine/module/game-object/GameObject';
import { isCreature } from '@engine/module/guards/isCreature';
import { sharedVisuals } from '@engine/multiplayer/multiplayerRole';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

/** The script name of a beam in removefxondeath.2da. */
const EFFECT_TYPE_BEAM = 21;

export class GameObjectEffectService {
  constructor(
    private readonly host: GameObject,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  initEffects(){
    for(let i = this.host.effects.length - 1; i >= 0; i--){
      const type = this.host.effects[i]?.type;
      if(type === GameEffectType.EffectDamage || type === GameEffectType.EffectDeath){
        this.host.effects.splice(i, 1);
      }
    }
    // A copy: applying one effect can put another ahead of it.
    for(const effect of this.host.effects.slice()){
      if(!effect) continue;
      effect.initialize();
      effect.setAttachedObject(this.host);
      effect.onApply(this.host);
    }
    // What the owner no longer takes (it can't be hurt now) goes.
    if(this.host.effects.some((effect) => effect?.refused)){
      this.host.effects = this.host.effects.filter((effect) => !effect?.refused);
    }
  }

  resolveEffectObjectReferences(){
    for(const effect of this.host.effects) effect?.resolveObjectReferences?.();
  }

  addEffect(effect: GameEffect, type = 0, duration = 0){
    if(!effect){
      console.warn('AddEffect', 'Invalid GameEffect', effect);
      return;
    }
    if(effect.type == GameEffectType.EffectLink){
      const linked = effect as EffectLink;
      // Linked effects share one id, so removing any of them by id takes the
      // whole link with it (a poison wearing off lifts the slow linked to it).
      if(!linked.id && this.runtime.getModule()){
        linked.setId(this.runtime.nextEffectId());
      }
      linked.setDurationType(type);
      linked.setDuration(duration);
      linked.updateLinked();
      for(const child of [linked.effect1, linked.effect2]){
        if(child) this.host.addEffect(child, type, duration);
      }
      return;
    }
    if(!effect.initialized) effect.initialize();
    if(!effect.id && this.runtime.getModule()){
      effect.setId(this.runtime.nextEffectId());
    }
    effect.setAttachedObject(this.host);
    sharedVisuals()?.onObject(this.host, effect);
    effect.loadModel();
    effect.onApply(this.host);
    if(!effect.applied || effect.discardAfterApply) return;
    this.stampTemporaryExpiry(effect);
    if(
      effect.type === GameEffectType.EffectDamage ||
      effect.type === GameEffectType.EffectDeath ||
      effect.type === GameEffectType.EffectResurrection ||
      effect.type === GameEffectType.EffectHeal
    ) return;
    this.insertInOrder(effect);
  }

  /** The list is kept in order of effect type, the newest last among its own kind. */
  private insertInOrder(effect: GameEffect){
    const effects = this.host.effects;
    let at = effects.length;
    while(at > 0 && effects[at - 1]?.type > effect.type) at--;
    effects.splice(at, 0, effect);
  }

  /**
   * A temporary effect applied in play runs for its duration from now. One
   * that arrives with no expiry (an internal state an instant effect spawns,
   * for one) would otherwise never count down. Effects restored from a save
   * keep the expiry they were saved with.
   */
  stampTemporaryExpiry(effect: GameEffect){
    if(effect.getDurationType?.() !== GameEffectDurationType.TEMPORARY) return;
    if(effect.expireDay || effect.expireTime) return;
    if(this.runtime.isLoadingSave?.()) return;
    const future = this.runtime.getModule()?.timeManager?.getFutureTimeFromSeconds(Math.max(0, effect.duration || 0));
    if(!future) return;
    effect.setExpireDay(future.pauseDay);
    effect.setExpireTime(future.pauseTime);
  }

  getEffect(type = -1){
    // Called every frame per object (hasEffect, isPoisoned...): a plain loop, no closure.
    const effects = this.host.effects;
    for(let i = 0; i < effects.length; i++){
      const effect = effects[i];
      if(effect.type == type) return effect;
    }
    return undefined;
  }

  hasEffect(type = -1){
    return !!this.host.getEffect(type);
  }

  removeEffectsByCreator(creator: GameObject){
    if(!creator) return;
    for(let i = this.host.effects.length - 1; i >= 0; i--){
      const effect = this.host.effects[i];
      if(effect?.getCreator() == creator){
        this.host.effects.splice(i, 1)[0].onRemove();
      }
    }
  }

  clearAllEffects(retainSelfBuffs: boolean = false){
    if(this.host.effects.length) this.host.setCommadable?.(1);
    for(const effect of this.host.effects.slice()){
      if(!effect) continue;
      const duration = effect.getDurationType?.() ?? (effect.subType & 0x07);
      if(duration === 3 || duration === 4 || effect.type === 0x09) continue;
      if(retainSelfBuffs && effect.creator === this.host) continue;
      this.host.removeEffect(effect);
    }
  }

  clearEffectsOnDeath(){
    for(const effect of this.host.effects.slice()){
      if(!effect) continue;
      const duration = effect.getDurationType?.() ?? (effect.subType & 0x07);
      if(duration === 3 || duration === 4 || effect.type === 0x09) continue;
      if(this.host.isEffectToIgnoreOnDeath(effect)) continue;
      this.host.removeEffect(effect);
    }
  }

  /** Effects a body keeps, as removefxondeath.2da lists them; a beam there covers beam visuals too. */
  isEffectToIgnoreOnDeath(effect: GameEffect): boolean {
    if(!effect) return false;
    const isBeamVisual = effect.type === GameEffectType.EffectVisualEffect && (effect as any).visualEffect?.type_fd === 'B';
    const constant = getEffectTypeConstant(effect);
    const rows: any[] = Object.values(TwoDAManager.datatables.get('removefxondeath')?.rows ?? {});
    return rows.some((row) => {
      const kept = Number(row.effecttype);
      return kept > 0 && (kept === constant || (kept === EFFECT_TYPE_BEAM && isBeamVisual));
    });
  }

  removeEffectsByType(type: number = -1){
    let effect = this.host.getEffect(type);
    while(effect){
      const index = this.host.effects.indexOf(effect);
      if(index >= 0) this.host.effects.splice(index, 1)[0].onRemove();
      effect = this.host.getEffect(type);
    }
  }

  /** Removes every effect carrying this id: an effect and everything linked to it. */
  removeEffectsById(id: number){
    if(!id) return;
    for(let i = this.host.effects.length - 1; i >= 0; i--){
      if(this.host.effects[i]?.id === id){
        this.host.effects.splice(i, 1)[0].onRemove();
      }
    }
  }

  removeEffect(effect: GameEffect){
    if(!effect) return;
    const index = this.host.effects.indexOf(effect);
    if(index >= 0){
      this.host.effects.splice(index, 1)[0].onRemove();
      return;
    }
    // A script's own effect value: the host holds the copy made when it was applied.
    if(effect.copiedFrom) return;
    for(let i = this.host.effects.length - 1; i >= 0; i--){
      const applied = this.host.effects[i];
      if(applied?.copiedFrom === effect){
        this.host.effects.splice(i, 1)[0].onRemove();
      }
    }
  }

  /** Spell immunity names one spell, or -1 for all of them. */
  private isImmuneToSpell(spellId: number | undefined): boolean {
    return this.host.effects.some((effect) => {
      if(effect?.type !== GameEffectType.EffectSpellImmunity) return false;
      const immuneTo = effect.getInt(0);
      return immuneTo === -1 || immuneTo === spellId;
    });
  }

  /**
   * ResistForce as both games run it. Only a Force power (spells.2da UserType 1)
   * can be resisted, and only by a creature that has Force resistance: it resists
   * when d20 + the caster's level is below that resistance. A creature with none
   * never resists. For any other UserType, K1 returns -1; TSL returns 0 for
   * UserType 2 and -1 for the rest. No spell, or a target that is not a creature,
   * gives 0. A creature immune to the spell gives 2 whatever its UserType.
   */
  resistForce(caster: GameObject, spell?: { id?: number; userType?: number; inate?: number } | null): number {
    if(!caster || !spell) return 0;
    if(!isCreature(this.host)) return 0;
    if(this.isImmuneToSpell(spell.id)) return 2;
    const userType = spell.userType | 0;
    if(userType !== 1){
      if(this.runtime.getGameKey() === 'k2' && userType === 2) return 0;
      return -1;
    }
    const resistance = getForceResistanceBonus(this.host);
    if(resistance <= 0) return 0;
    const casterLevel = isCreature(caster)
      ? ((caster as any).getTotalClassLevel?.() | 0)
      : (spell.inate | 0) * 2 - 1;
    const roll = Dice.roll(1, DiceType.d20);
    if(roll + casterLevel >= resistance) return 0;
    logForceResisted(this.host, caster, { roll, level: casterLevel, resistance });
    return 1;
  }
}
