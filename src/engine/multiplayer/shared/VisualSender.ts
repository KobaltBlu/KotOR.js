import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { CombatAttackData } from "@engine/combat/CombatAttackData";
import type { SpellCastInstance } from "@engine/combat/SpellCastInstance";
import type { EffectVisualEffect } from "@engine/effects/EffectVisualEffect";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isCreature } from "@engine/module/guards/isCreature";
import type { Floats, HeardAs, VisualHooks } from "@engine/multiplayer/multiplayerRole";
import { encodeShared, FlashPlace, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import type { Vector3 } from "@math";

type Flash = SharedBody<SharedEvent.Flash>;

const LASTING = new Set<GameEffectType>([
  GameEffectType.EffectVisualEffect, GameEffectType.EffectBeam, GameEffectType.EffectDisguise,
]);

const casterOf = (effect: GameEffect): number => effect.creatorObjectId >>> 0;

function isLasting(effect: GameEffect): boolean {
  if(!LASTING.has(effect.type)) return false;
  return effect.type !== GameEffectType.EffectVisualEffect || !(effect as EffectVisualEffect).isOneShot();
}

/** What stays visible on an object, and how fast it moves. */
export function looksTopic(object: GameObject): SharedTopic {
  const lasting = object.effects.filter(isLasting).slice(0, 64).map((effect) => ({
    id: effect.id >>> 0,
    type: effect.type as number,
    row: effect.getInt(0) | 0,
    node: effect.getInt(1) | 0,
    missed: effect.type === GameEffectType.EffectBeam && !!effect.getInt(2),
    hook: effect.getString(0) || '',
    caster: casterOf(effect),
  }));
  const speed = isCreature(object) ? object.movementRate : 1;
  return {
    key: `looks:${object.id}`,
    kind: SharedEvent.Looks,
    mark: `${speed}|${lasting.map((e) => `${e.type}:${e.row}:${e.id}`).join()}`,
    encode: () => encodeShared(SharedEvent.Looks, { object: object.id, speed, lasting }),
  };
}

/** On the host: tells guests about shots, powers and other visuals as they happen. */
export class VisualSender implements VisualHooks {
  #serials = new WeakMap<SpellCastInstance, number>();
  #nextSerial = 1;

  constructor(private send: (kind: SharedEvent, data: Uint8Array) => void){}

  #flash(body: Partial<Flash>): void {
    this.send(SharedEvent.Flash, encodeShared(SharedEvent.Flash, {
      place: FlashPlace.OnObject, object: 0, row: 0, hook: '', caster: 0, durationType: 0, seconds: 0, x: 0, y: 0, z: 0, ...body,
    }));
  }

  onObject(object: GameObject, effect: GameEffect): void {
    if(effect.type !== GameEffectType.EffectVisualEffect || isLasting(effect)) return;
    this.#flash({ object: object.id, row: effect.getInt(0) | 0, hook: effect.getString(0) || '', caster: casterOf(effect) });
  }

  atPlace(effect: GameEffect, { x, y, z }: Vector3): void {
    if(effect.type !== GameEffectType.EffectVisualEffect) return;
    this.#flash({
      place: FlashPlace.AtPlace, row: effect.getInt(0) | 0, hook: effect.getString(0) || '',
      durationType: effect.getDurationType(), seconds: effect.duration || 0, x, y, z,
    });
  }

  groundMark({ x, y, z }: Vector3): void {
    this.#flash({ place: FlashPlace.Ground, x, y, z });
  }

  bolt(shooter: Creature, attack: CombatAttackData, { x, y, z }: Vector3): void {
    this.send(SharedEvent.Bolt, encodeShared(SharedEvent.Bolt, {
      shooter: shooter.id, offHand: attack.weaponAttackType === 2, flightMs: attack.reaxnDelay || 1, x, y, z,
      defender: attack.reactObject?.id ?? 0, result: attack.attackResult | 0, onwardMs: attack.deflectedTravelMs || 0,
    }));
  }

  hit(attacker: Creature, attack: CombatAttackData): void {
    this.send(SharedEvent.Hit, encodeShared(SharedEvent.Hit, {
      attacker: attacker.id, target: attack.reactObject?.id ?? 0, result: attack.attackResult | 0, weapon: attack.weaponAttackType | 0,
    }));
  }

  sound(object: GameObject, heardAs: HeardAs, resref: string): void {
    this.send(SharedEvent.Sound, encodeShared(SharedEvent.Sound, { object: object.id, heardAs, resref }));
  }

  float(target: GameObject, what: Floats, source: GameObject | undefined, amount: number): void {
    this.send(SharedEvent.Float, encodeShared(SharedEvent.Float, { target: target.id, what, source: source?.id ?? 0, amount: amount | 0 }));
  }

  castStarted(cast: SpellCastInstance): void {
    const serial = this.#nextSerial++;
    this.#serials.set(cast, serial);
    const { x, y, z } = cast.projectileTarget;
    this.send(SharedEvent.Cast, encodeShared(SharedEvent.Cast, {
      serial, caster: cast.owner.id, target: cast.target?.id ?? 0, spell: cast.spell?.id ?? -1, x, y, z,
      conjureMs: cast.conjureTime || 0, castMs: cast.castTime || 0, path: cast.projectilePathOverride | 0,
      held: cast.holdOnHand, landing: cast.impactAtProjectileLanding, models: cast.projectileModelCandidates.slice(0, 8),
    }));
  }

  castReleased(cast: SpellCastInstance, flightMs: number): void {
    this.#changed(cast, false, flightMs);
  }

  castStopped(cast: SpellCastInstance): void {
    this.#changed(cast, true, 0);
  }

  #changed(cast: SpellCastInstance, stopped: boolean, flightMs: number): void {
    const serial = this.#serials.get(cast);
    if(serial) this.send(SharedEvent.CastChange, encodeShared(SharedEvent.CastChange, { serial, stopped, flightMs }));
  }
}
