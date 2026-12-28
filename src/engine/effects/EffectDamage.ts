import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import {
  applyDamageImmunity,
  applyDamageReduction,
  applyDamageResistance,
  damageFlagsFromChannels,
  reportAbsorptionTo,
  sumDamageChannels,
} from "@engine/combat/damageMitigation";
import { floatDamageDone, floatDamageTaken } from "@engine/combat/floatingNumbers";
import { logDamage } from "@engine/combat/combatLog";
import { damageTypeFlagToChannel } from "@engine/combat/damageBonus";
import { applyPartyDifficultyDamage } from "@engine/combat/difficultySettings";
import { GameState } from "@engine/runtime/GameState";
import { BitWise } from "@core/utility/BitWise";
import { DamageType } from "@core/enums/combat/DamageType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import type { Creature } from "@engine/module/creature/Creature";
import { isCreature } from "@engine/module/guards/isCreature";
import { isPlaceable } from "@engine/module/guards/isPlaceable";

/** Bludgeoning, piercing, slashing and untyped weapon damage. */
const PHYSICAL_DAMAGE_FLAGS = 0x4007;

/**
 * EffectDamage class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * onApply
 *
 * @file EffectDamage.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectDamage extends GameEffect {
  /** Resolved HP loss after mitigation (set in onApply). */
  resolvedDamage = 0;

  constructor(){
    super();
    this.type = GameEffectType.EffectDamage;

    this.setNumIntegers(21);
    this.intList.fill(-1, 0, 15);

    // intList[0..14] : typed damage channels (DamageType index; -1 = unused)
    // intList[15] : unused / reserved
    // intList[16] : pause / anim timing (ms)
    // intList[17] : Damage Type flags (DAMAGE_TYPE_*)
    // intList[18] : Damage Power (DAMAGE_POWER_*)
    // intList[19] : 1 = combat-packaged (already mitigated); 0 = run Immunity→Resist→DR
    // intList[20] : 1 = damage-shield sourced (skip ResolveDamageShields)
  }

  onApply(){
    if(this.applied)
      return;

    super.onApply();

    if(!BitWise.InstanceOf(this.object?.objectType, GameObjectType.GameObject)){
      return;
    }

    const channels = this.getChannelArray();
    const fallen = !!this.object.isDead?.();
    // Powers, grenades and scripts rattle a closed container, even one they can't hurt. Weapons don't.
    if(this.getInt(19) !== 1 && isPlaceable(this.object)) this.object.shake?.();

    // Plot / immortal: zero damage (zeroes non-negative channels)
    if(this.object.plot){
      for(let i = 0; i < 15; i++){
        if(channels[i] >= 0) channels[i] = 0;
      }
      this.writeChannels(channels);
      this.resolvedDamage = 0;
      this.logToParty(channels, 0);
      if(!fallen) floatDamageDone(this.object, this.creator, 0);
      this.object.combatData.lastDamager = this.creator;
      this.object.assignHostileActor(this.creator);
      this.rememberAmounts(channels);
      this.object.onDamaged?.(false);
      return;
    }

    const alreadyMitigated = this.getInt(19) === 1;
    // Combat-packaged: sum typed channels (already mitigated).
    // Script EffectDamage: mitigates using int[14] (also written beside the typed channel).
    let amount = alreadyMitigated
      ? sumDamageChannels(channels)
      : (this.getInt(14) >= 0 ? this.getInt(14) : sumDamageChannels(channels));

    const scriptedHit = !alreadyMitigated && amount > 0;
    if(scriptedHit){
      let flags = this.getInt(17);
      if(!flags || flags < 0){
        flags = damageFlagsFromChannels(channels);
      }
      // Damage reduction only stops physical damage here, and the power a
      // script asked for doesn't help it through.
      const report = reportAbsorptionTo(this.object, this.creator);
      amount = applyDamageImmunity(this.object, amount, flags, report);
      amount = applyDamageResistance(this.object, amount, flags, report);
      if(flags & PHYSICAL_DAMAGE_FLAGS) amount = applyDamageReduction(this.object, amount, 0, report);
      // Mirror : write resolved total into every positive channel for last-damage state
      for(let i = 0; i < 15; i++){
        if(channels[i] >= 0) channels[i] = amount;
      }
      this.writeChannels(channels);
    }

    amount = Math.min(Math.max(amount, 0), 10000);
    this.logToParty(channels, amount);

    if(!fallen && (amount > 0 || scriptedHit)) floatDamageDone(this.object, this.creator, amount);

    const reached = amount > 0;
    // Test knob: scale outgoing damage from the PC / party members.
    const scale = GameState.DEBUG_PC_DAMAGE_SCALE;
    if(scale !== 1 && scale >= 0 && this.creator && GameState.PartyManager?.party?.indexOf(this.creator as any) >= 0){
      amount = Math.floor(amount * scale);
    }

    // DoDamage — difficultyopt MULTIPLIER + DiffSettings MinHP1
    if(typeof (this.object as any)?.isPartyMember === 'function'){
      amount = applyPartyDifficultyDamage(this.object as any, amount);
    }

    this.resolvedDamage = amount;
    if(!fallen && reached){
      const lent = Math.max(0, (this.object as any).temporaryHitPoints | 0);
      floatDamageTaken(this.object, this.creator, Math.max(0, amount - lent));
    }
    if(amount > 0){
      this.object.subtractHP(amount);
      if(!alreadyMitigated) this.showPain(channels);
    }
    this.object.combatData.lastDamager = this.creator;
    this.object.assignHostileActor(this.creator);
    this.rememberAmounts(channels);

    // Script damage counts as a blow even when protections stopped all of it;
    // a weapon hit that came to nothing doesn't.
    if(amount > 0 || scriptedHit) this.object.onDamaged?.(amount > 0);
  }

  /**
   * A creature hurt by anything but a weapon flinches. Electricity and the dark
   * side make one that is standing by convulse instead, which holds up its round.
   */
  private showPain(channels: number[]){
    if(!isCreature(this.object)) return;
    const creature = this.object as Creature;
    if(creature.isDead?.() || creature.isDebilitated?.()) return;
    if(channels[DamageType.ELECTRICAL] < 1 && channels[DamageType.DARK_SIDE] < 1){
      creature.playOverlayAnimation?.(ModuleCreatureAnimState.DAMAGED);
      return;
    }
    const stance = creature.animationState?.index;
    if(stance !== ModuleCreatureAnimState.PAUSE && stance !== ModuleCreatureAnimState.READY) return;
    const round = creature.combatRound;
    const length = this.getInt(16);
    if(round && !round.roundPaused){
      round.pauseRound?.(this.creator, length);
      round.decrementRoundLength?.(length);
    }
    creature.setAnimationState?.(ModuleCreatureAnimState.SPASM);
  }

  /** GetLastDamageAmountByFlags / GetTotalDamageDealt state */
  private rememberAmounts(channels: number[]){
    const lastDmg = this.object.combatData.lastDamageAmounts;
    if(!lastDmg) return;
    for(let i = 0; i < 15; i++){
      lastDmg[i] = channels[i] >= 0 ? channels[i] : 0;
    }
  }

  /** Damage of one kind that no resistance, immunity or damage shield answers to. */
  setUnmitigated(channel: DamageType, amount: number){
    this.setInt(channel, amount);
    this.setInt(19, 1);
    this.setInt(20, 1);
  }

  /** The log counts the part of a hit that has no kind of its own as the weapon's. */
  private logToParty(channels: number[], total: number){
    const typed = channels.slice(0, DamageType.BASE);
    if(this.getInt(19) === 1){
      const generic = channels.slice(DamageType.BASE).filter((value) => value >= 0);
      if(generic.length){
        const own = damageTypeFlagToChannel(Math.max(0, this.getInt(17) || 0) || 1);
        typed[own] = Math.max(0, typed[own]) + generic.reduce((sum, value) => sum + value, 0);
      }
    }
    logDamage(this.object, this.creator, typed, total, isCreature(this.object));
  }

  getChannelArray(): number[] {
    const channels: number[] = new Array(15);
    for(let i = 0; i < 15; i++){
      const v = this.getInt(i);
      channels[i] = (v === undefined || v === null) ? -1 : v;
    }
    return channels;
  }

  writeChannels(channels: number[]){
    for(let i = 0; i < 15; i++){
      this.setInt(i, channels[i]);
    }
  }

  getTypedDamageTotal(): number {
    return sumDamageChannels(this.getChannelArray());
  }

  getDamageAmount(){
    if(this.resolvedDamage > 0 || this.applied){
      return this.resolvedDamage;
    }
    const total = this.getTypedDamageTotal();
    if(total <= 0) return 0;
    return Math.min(Math.max(total, 1), 10000);
  }

  getDamageType(){
    return this.getInt(17);
  }

  getDamagePower(){
    return this.getInt(18);
  }

}
