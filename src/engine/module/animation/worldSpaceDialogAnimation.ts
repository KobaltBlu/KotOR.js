import { Quaternion, Vector3 } from "@math";

/**
 * World-space dialog CUT animations (`cut###w` and `cut###wl`, ids 1200..1327
 * and 1600..1727) are authored in area coordinates: their `cutscenedummy`
 * keys hold the actor's world position. While one plays, the actor's model is
 * drawn from the world origin with no rotation; the creature itself keeps its
 * position and facing, and the model goes back to its own pose once another
 * animation takes over.
 */
export function isWorldDialogStuntAnimation(animationId: number): boolean {
  const id = animationId | 0;
  return (id >= 0x4b0 && id <= 0x52f) || (id >= 0x640 && id <= 0x6bf);
}

type PoseNode = { position: Vector3; quaternion: Quaternion };

export interface WorldSpaceAnimationPose {
  /** The clip being played from the world origin. */
  animation: unknown;
  /** The model's own local pose, restored when the clip ends. */
  position: Vector3;
  quaternion: Quaternion;
}

/** Remember the model's local pose before a world-space clip moves it. */
export function beginWorldSpaceAnimationPose(model: PoseNode, animation: unknown): WorldSpaceAnimationPose {
  return {
    animation,
    position: model.position.clone(),
    quaternion: model.quaternion.clone(),
  };
}

/**
 * Pose `model` under `container` so it sits at the world origin with no
 * rotation: its local transform is the inverse of the container's.
 */
export function applyWorldOriginPose(model: PoseNode, container: PoseNode): void {
  model.quaternion.copy(container.quaternion).invert();
  model.position.copy(container.position).negate().applyQuaternion(model.quaternion);
}

/** Put the model back to the local pose it had before the clip. */
export function endWorldSpaceAnimationPose(model: PoseNode, pose: WorldSpaceAnimationPose): void {
  model.position.copy(pose.position);
  model.quaternion.copy(pose.quaternion);
}
