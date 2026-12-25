import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { CombatAttackData } from "@engine/combat/CombatAttackData";
import { spawnCombatProjectile } from "@engine/combat/CombatProjectile";
import { spawnGroundMark } from "@engine/combat/rangedImpactVfx";
import { SpellCastInstance } from "@engine/combat/SpellCastInstance";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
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

/** On a guest: shows the host's shots, powers and other visuals. */
export class VisualPlayer {
  #casts = new Map<number, SpellCastInstance>();

  looks({ object: id, speed, lasting }: Looks): void {
    const target = object(id);
    if(!target) return;
    target.movementSpeed = speed;
    const wanted = new Map(lasting.map((e) => [key(e.type, e.row, e.id), e]));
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

  bolt({ shooter, offHand, flightMs, x, y, z }: SharedBody<SharedEvent.Bolt>): void {
    const creature = object(shooter) as Creature | undefined;
    if(!creature) return;
    spawnCombatProjectile(creature, {
      rangedAttack: true, weaponAttackType: offHand ? 2 : 1, reaxnDelay: flightMs,
      rangedTargetX: x, rangedTargetY: y, rangedTargetZ: z,
    } as CombatAttackData);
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
