import { getProjectileImpactPosition } from "@engine/combat/CombatProjectile";
import { GameState } from "@engine/runtime/GameState";
import { MDLLoader } from "@engine/loaders";
import { GameModels } from "@engine/render/gpu/GameModels";
import type { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Item } from "@engine/module/Item";
import { Quaternion, Vector3 } from "@math";

/** One stretch of the throw, between two objects. */
export type LightsaberThrowLeg = {
  from: GameObject;
  to: GameObject;
  /** When the lightsaber sets off, from the start of the throw. */
  startMs: number;
  durationMs: number;
};

/** The lightsaber flies with its front tipped up by this much (radians). */
const THROW_TILT = 1.2217305;

const _start = new Vector3();
const _end = new Vector3();
const _tilt = new Quaternion();
const _forward = new Vector3(1, 0, 0);
const _up = new Vector3(0, 0, 1);

/**
 * The stretches of a throw past every target and back to the thrower. The whole
 * trip takes totalMs however far it is, each stretch its share by length.
 */
export function planLightsaberThrow(thrower: GameObject, targets: GameObject[], totalMs: number): LightsaberThrowLeg[] {
  const path = [thrower, ...targets, thrower];
  const lengths = path.slice(1).map((to, i) => path[i].position.distanceTo(to.position));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let startMs = 0;
  return lengths.map((length, i) => {
    const durationMs = total > 0 ? Math.floor((length / total) * totalMs) : 0;
    const leg = { from: path[i], to: path[i + 1], startMs, durationMs };
    startMs += durationMs;
    return leg;
  });
}

/**
 * The lightsaber in the air. It keeps to the hand and to the bodies it passes
 * as they move, and is gone once it is back or the hand holds its weapon again.
 */
export class ThrownLightsaber {
  owner: Creature;
  legs: LightsaberThrowLeg[];
  model: GpuOdysseyModel | undefined;
  durationMs: number;
  elapsedMs: number = 0;
  completed: boolean = false;
  disposed: boolean = false;

  constructor(owner: Creature, legs: LightsaberThrowLeg[]){
    this.owner = owner;
    this.legs = legs;
    this.durationMs = legs.reduce((sum, leg) => sum + leg.durationMs, 0);
  }

  private endPoint(object: GameObject, out: Vector3): Vector3 {
    if(object === this.owner && this.owner.model?.getNodeWorldPosition?.(['rhand'], out)) return out;
    return getProjectileImpactPosition(object, out);
  }

  currentLeg(): LightsaberThrowLeg {
    return this.legs.find((leg) => this.elapsedMs < leg.startMs + leg.durationMs) ?? this.legs[this.legs.length - 1];
  }

  getPosition(out: Vector3 = new Vector3()): Vector3 {
    const leg = this.currentLeg();
    const t = leg.durationMs > 0 ? Math.min(1, (this.elapsedMs - leg.startMs) / leg.durationMs) : 1;
    return out.lerpVectors(this.endPoint(leg.from, _start), this.endPoint(leg.to, _end), t);
  }

  syncModelTransform(){
    if(!this.model) return;
    this.getPosition(this.model.position);
    this.model.quaternion
      .setFromAxisAngle(_up, this.currentLeg().from.rotation?.z ?? 0)
      .multiply(_tilt.setFromAxisAngle(_forward, THROW_TILT));
    this.model.updateMatrixWorld(true);
  }

  attachModel(model: GpuOdysseyModel){
    this.model = model;
    model.animatedByOwner = true;
    this.syncModelTransform();
    (this.owner.context || GameState).group.effects.add(model);
    model.playAnimation('throwout', true);
    model.update(0);
  }

  update(delta: number = 0){
    if(this.disposed) return;
    this.elapsedMs += delta * 1000;
    if(this.elapsedMs >= this.durationMs){
      this.dispose();
      return;
    }
    this.syncModelTransform();
    this.model?.update(delta);
  }

  dispose(){
    if(this.disposed) return;
    this.disposed = true;
    this.completed = true;
    this.model?.removeFromParent();
    this.model?.dispose();
    this.model = undefined;
    if(this.owner?.thrownLightsaber === this) this.owner.thrownLightsaber = undefined;
  }
}

/** Send a copy of the weapon off along the legs of a throw. */
export function spawnThrownLightsaber(thrower: Creature, weapon: Item, legs: LightsaberThrowLeg[]): ThrownLightsaber {
  thrower.thrownLightsaber?.dispose();
  const thrown = new ThrownLightsaber(thrower, legs);
  thrower.thrownLightsaber = thrown;
  thrower.area?.attachCombatProjectile?.(thrown);

  const resref = weapon.getModelResRef?.();
  if(!resref) return thrown;
  void (async () => {
    try{
      const mdl = await MDLLoader.loader.load(resref);
      const model = await GameModels.create(mdl, { context: thrower.context || GameState, lighting: true });
      await model.ready;
      if(thrown.disposed) model.dispose();
      else thrown.attachModel(model);
    }catch(e){
      console.error('ThrownLightsaber', resref, e);
    }
  })();
  return thrown;
}
