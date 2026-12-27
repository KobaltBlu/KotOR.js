import { Quaternion, Vector3 } from "@math";
import type { Creature } from "@engine/module/creature/Creature";

const UP = new Vector3(0, 0, 1);

/** Lowest pitch of the ground normal, in degrees (90 is flat ground), a living creature leans with. */
const STANDING_MIN_PITCH = 40;
/** A body lies along ground whose normal's pitch is between these, and flat on anything gentler or steeper. */
const BODY_MIN_PITCH = 65;
const BODY_MAX_PITCH = 80;

const _normal = new Vector3();
const _target = new Quaternion();
const _facing = new Quaternion();
const _local = new Quaternion();

/** Whether a creature leans with ground of this normal. */
export function leansWithGround(normal: Vector3, dead: boolean, tilts: boolean): boolean {
  const pitch = Math.atan2(normal.z, Math.hypot(normal.x, normal.y)) * 180 / Math.PI;
  return dead ? pitch >= BODY_MIN_PITCH && pitch <= BODY_MAX_PITCH : tilts && pitch > STANDING_MIN_PITCH;
}

/**
 * Lean the model with the ground: bodies on slopes, and the wheeled droids
 * and large beasts whose appearance asks for it. Each change takes two
 * frames. The creature itself stays upright and only turns.
 */
export function updateGroundTilt(creature: Creature): void {
  const model = creature.model;
  if(!model || creature.worldSpaceAnimationPose) return;

  const dead = creature.isDead() || !!creature.getDeadTemp();
  const tilts = !!creature.getAppearance()?.groundtilt;
  _target.identity();
  if(dead || tilts){
    _normal.copy(creature.getGroundNormalForShadowBlob());
    if(leansWithGround(_normal, dead, tilts)) _target.setFromUnitVectors(UP, _normal);
  }

  const last = creature.groundTilt;
  if(_target.w === 1 && last.w === 1){
    if(!creature.leaning) return;
    creature.leaning = false;
    model.quaternion.identity();
    return;
  }
  creature.leaning = true;
  _facing.copy(creature.container.quaternion);
  _local.copy(_target).slerp(last, 0.5).multiply(_facing).premultiply(_facing.invert());
  model.quaternion.copy(_local);
  last.copy(_target);
}
