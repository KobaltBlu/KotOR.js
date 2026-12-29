import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { CombatAttackData } from "@engine/combat/CombatAttackData";
import { spawnCombatProjectile } from "@engine/combat/CombatProjectile";
import { floatDamageDone, floatDamageTaken, floatHealing, floatWord } from "@engine/combat/floatingNumbers";
import { playHitSparks } from "@engine/combat/hitSparks";
import { spawnGroundMark } from "@engine/combat/rangedImpactVfx";
import { SpellCastInstance } from "@engine/combat/SpellCastInstance";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isCreature } from "@engine/module/guards/isCreature";
import { ownHero } from "@engine/multiplayer/hero/storyParty";
import { Floats, HeardAs } from "@engine/multiplayer/multiplayerRole";
import { FlashPlace } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import EngineLocation from "@engine/runtime/EngineLocation";
import { GameState } from "@engine/runtime/GameState";
import { TalentSpell } from "@engine/talents";
import { Vector3 } from "@math";

type Looks = SharedBody<SharedEvent.Looks>;

const object = (id: number): GameObject | undefined => {
  const found = id ? GameState.GameObjectManager.GetClientObjectById(id) : undefined;
  return found?.destroyed ? undefined : found;
};

const key = (type: number, row: number, id: number): string => `${type}:${row}:${id}`;

function makeLasting({ type, row, node, missed, hook, caster, id }: Looks['lasting'][number]): GameEffect | undefined {
  const { EffectVisualEffect, EffectBeam, EffectDisguise } = GameState.GameEffectFactory;
  const effect = type === GameEffectType.EffectVisualEffect ? new EffectVisualEffect()
    : type === GameEffectType.EffectBeam ? new EffectBeam()
    : type === GameEffectType.EffectDisguise ? new EffectDisguise() : undefined;
  if(!effect) return undefined;
  effect.setInt(0, row);
  effect.setInt(1, node);
  effect.setInt(2, missed ? 1 : 0);
  if(hook) effect.setString(0, hook);
  effect.setCreator(caster);
  effect.setObject(0, caster);
  effect.setId(id);
  // The host says when it goes.
  effect.setDurationType(GameEffectDurationType.PERMANENT);
  return effect;
}

/** A stand-in made to look like the player looks like the guest's own hero to the guest. */
function rowFor(target: GameObject, { type, row }: { type: number; row: number }): number {
  if(type !== GameEffectType.EffectDisguise) return row;
  const { ActualPlayerTemplate, party } = GameState.PartyManager;
  const hero = ownHero();
  if(!hero || party.includes(target as Creature)) return row;
  if(row !== ActualPlayerTemplate?.getFieldByLabel('Appearance_Type')?.getValue()) return row;
  return hero.pm_IsDisguised ? hero.pm_Appearance : hero.appearance;
}

/** On a guest: shows the host's shots, powers and other visuals. */
export class VisualPlayer {
  #casts = new Map<number, SpellCastInstance>();

  /** For stand-ins that were already dressed when the guest came in. */
  dressStandIns(creatures: readonly Creature[]): void {
    for(const creature of creatures){
      for(const effect of creature.effects){
        const row = effect.getInt(0);
        const own = rowFor(creature, { type: effect.type, row });
        if(own === row) continue;
        effect.setInt(0, own);
        creature.setAppearance(own);
        creature.loadModel().catch((e) => console.error('Could not dress a stand-in', e));
      }
    }
  }

  looks({ object: id, speed, lasting }: Looks): void {
    const target = object(id);
    if(!target) return;
    if(isCreature(target)) target.movementRate = speed;
    const wanted = new Map(lasting.map((e) => ({ ...e, row: rowFor(target, e) })).map((e) => [key(e.type, e.row, e.id), e]));
    for(const effect of target.effects.slice()){
      const known = effect?.type === GameEffectType.EffectVisualEffect || effect?.type === GameEffectType.EffectBeam
        || effect?.type === GameEffectType.EffectDisguise;
      if(!known) continue;
      const shown = key(effect.type, effect.getInt(0) | 0, effect.id >>> 0);
      if(wanted.delete(shown)) continue;
      const oneShot = effect instanceof GameState.GameEffectFactory.EffectVisualEffect && effect.isOneShot();
      if(!oneShot) target.removeEffect(effect);
    }
    for(const entry of wanted.values()){
      const effect = makeLasting(entry);
      if(effect) target.addEffect(effect, GameEffectDurationType.PERMANENT);
    }
  }

  flash(body: SharedBody<SharedEvent.Flash>): void {
    const position = new Vector3(body.x, body.y, body.z);
    if(body.place === FlashPlace.Ground){
      spawnGroundMark(position);
      return;
    }
    const effect = new GameState.GameEffectFactory.EffectVisualEffect();
    effect.setInt(0, body.row);
    if(body.hook) effect.setString(0, body.hook);
    effect.setCreator(body.caster);
    effect.setDurationType(body.durationType);
    if(body.place === FlashPlace.OnObject){
      object(body.object)?.addEffect(effect, body.durationType);
      return;
    }
    const module = GameState.module;
    if(!module) return;
    effect.setDuration(body.seconds);
    if(body.durationType === GameEffectDurationType.TEMPORARY && body.seconds > 0){
      const end = module.timeManager.getFutureTimeFromSeconds(body.seconds);
      effect.setExpireDay(end.pauseDay);
      effect.setExpireTime(end.pauseTime);
    }
    effect.initialize();
    module.addEffect(effect, new EngineLocation(body.x, body.y, body.z));
  }

  bolt({ shooter, offHand, flightMs, x, y, z, defender, result, onwardMs }: SharedBody<SharedEvent.Bolt>): void {
    const creature = object(shooter) as Creature | undefined;
    if(!creature) return;
    const projectile = spawnCombatProjectile(creature, {
      rangedAttack: true, weaponAttackType: offHand ? 2 : 1, reaxnDelay: flightMs,
      rangedTargetX: x, rangedTargetY: y, rangedTargetZ: z,
      reactObject: object(defender), attackResult: result, deflectedTravelMs: onwardMs,
    } as CombatAttackData);
    if(!projectile) return;
    // The host sends the defender's swing and the mark on the ground by themselves.
    projectile.swingBy = undefined;
    projectile.splat = undefined;
  }

  hit({ attacker, target, result, weapon }: SharedBody<SharedEvent.Hit>): void {
    const creature = object(attacker) as Creature | undefined;
    if(!creature) return;
    // A flinch comes with the other animations.
    playHitSparks({ reactObject: object(target), attackResult: result, weaponAttackType: weapon } as CombatAttackData, creature);
  }

  sound({ object: id, heardAs, resref }: SharedBody<SharedEvent.Sound>): void {
    const source = object(id);
    if(!source?.audioEmitter) return;
    if(heardAs === HeardAs.Voice){
      (source as Creature).sayVoiceLine?.(resref);
    }else if(heardAs === HeardAs.Blow){
      source.audioEmitter.setPriorityGroupId(AudioPriorityGroup.COMBAT);
      source.audioEmitter.playSoundFireAndForget(resref);
    }else{
      source.audioEmitter.playSound(resref);
    }
  }

  float({ target: id, what, source, amount }: SharedBody<SharedEvent.Float>): void {
    const target = object(id);
    if(what === Floats.Done) floatDamageDone(target, object(source), amount);
    else if(what === Floats.Taken) floatDamageTaken(target, object(source), amount);
    else if(what === Floats.Healed) floatHealing(target, amount);
    else floatWord(target, object(source), amount);
  }

  cast(body: SharedBody<SharedEvent.Cast>): void {
    const caster = object(body.caster);
    const area = GameState.module?.area;
    if(!caster || !area || body.spell < 0) return;
    for(const [serial, old] of this.#casts) if(old.completed) this.#casts.delete(serial);
    const cast = new SpellCastInstance(caster, object(body.target) as GameObject, new TalentSpell(body.spell));
    cast.showOnly = true;
    cast.applySpellData({ fake: true });
    cast.targetLocation.set(body.x, body.y, body.z);
    cast.projectilePathOverride = body.path;
    cast.projectileModelCandidates = body.models;
    cast.holdOnHand = body.held;
    area.attachSpellInstance(cast);
    cast.init();
    // As the host worked them out, in place of this machine's own guess.
    cast.conjureTime = body.conjureMs;
    cast.castTime = body.castMs;
    cast.impactAtProjectileLanding = body.landing;
    this.#casts.set(body.serial, cast);
  }

  castChange({ serial, stopped, flightMs }: SharedBody<SharedEvent.CastChange>): void {
    const cast = this.#casts.get(serial);
    if(!cast) return;
    if(stopped) cast.interrupt();
    else cast.releaseFromHandHold(flightMs);
  }
}
