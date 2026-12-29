import { Quaternion, Ray, Vector3 } from "@math";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { spawnImpactModel } from "@engine/combat/rangedImpactVfx";
import type { Creature } from "@engine/module/creature/Creature";
import { rayHitModel } from "@engine/module/modelPick";

const DUST = 'fx_step_dust';
const SPLASH = 'fx_step_splash';

/** surfacemat.2da rows: dirt; water, shallow and deep, swamp and mud. */
const DUSTY = [1];
const WET = [6, 11, 12, 13];

/** Footstep types (footstepsounds.2da rows) that leave no mark. */
const UNMARKED_TYPES = [6, 7];

/** Steps are drawn this much farther off than they are heard. */
const EXTRA_RANGE = 2;
/** How far in front of the creature the foot comes down. */
const SPLASH_AHEAD = 0.5;
const DUST_AHEAD = 0.1;
/** Splashes land up to this far to either side, in steps of a centimetre. */
const SPLASH_SPREAD = 20;
/** Where the water is taken to be when nothing is found above the feet. */
const DEFAULT_DEPTH = 0.35;

const Z_AXIS = new Vector3(0, 0, 1);

/** The dust and splashes a creature's feet kick up. */
export class FootstepVisuals {
  /** Height of the water it is wading in. */
  private waterHeight: number | undefined;

  constructor(private readonly creature: Creature){}

  /** A foot came down. */
  step(footstepType: number): void {
    const surface = this.creature.collisionManager?.surfaceId;
    const wet = WET.includes(surface);
    const wading = this.waterHeight !== undefined;
    if(!wet) this.waterHeight = undefined;
    if(!wet && !DUSTY.includes(surface)) return;
    if(UNMARKED_TYPES.includes(footstepType) || !this.isNearListener()) return;

    const { position } = this.creature;
    const facing = this.creature.getFacing();
    const at = position.clone();
    const pose = this.creature.animationState?.index;
    const back = pose === ModuleCreatureAnimState.WALKING_BACK;
    if(back || pose === ModuleCreatureAnimState.WALKING || pose === ModuleCreatureAnimState.RUNNING){
      const ahead = (wet ? SPLASH_AHEAD : DUST_AHEAD) * (back ? -1 : 1);
      at.x += -Math.sin(facing) * ahead;
      at.y += Math.cos(facing) * ahead;
      if(wet){
        const side = Math.floor(Math.random() * SPLASH_SPREAD) * (Math.random() < 0.5 ? -0.01 : 0.01);
        at.x += Math.cos(facing) * side;
        at.y += Math.sin(facing) * side;
      }
    }
    if(wet){
      if(!wading || Math.abs(position.z - this.waterHeight!) > 1) this.waterHeight = this.findWaterHeight();
      at.z = this.waterHeight!;
    }
    spawnImpactModel(wet ? SPLASH : DUST, at, this.creature.context, new Quaternion().setFromAxisAngle(Z_AXIS, facing));
  }

  /** The first surface of the room met looking down from a metre above the feet. */
  private findWaterHeight(): number {
    const { position, room } = this.creature;
    if(room?.model){
      const from = new Vector3(position.x, position.y, position.z + 1);
      const distance = rayHitModel(new Ray(from, new Vector3(0, 0, -1)), room.model, 1);
      if(Number.isFinite(distance)) return from.z - distance + 0.01;
    }
    return position.z + DEFAULT_DEPTH;
  }

  private isNearListener(): boolean {
    const { footstepEmitter } = this.creature;
    const range = footstepEmitter.maxDistance + EXTRA_RANGE;
    return footstepEmitter.getListenerDistanceSq() <= range * range;
  }
}
