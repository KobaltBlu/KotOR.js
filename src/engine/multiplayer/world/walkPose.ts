import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";

/** Whether a pose is played at the pace of the ground covered (`Creature.animSpeed`) and not at a speed of its own. */
export function isWalkPose(pose: number): boolean {
  return pose === ModuleCreatureAnimState.RUNNING || pose === ModuleCreatureAnimState.WALKING || pose === ModuleCreatureAnimState.WALKING_BACK;
}
