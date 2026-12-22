import type { GameObject } from "@engine/module/game-object/GameObject";
import type { WalkableAttachment } from "@engine/movement/areaMovementQueries";
import { commitWorldTransform } from "@engine/render/worldMatrix";

/**
 * Apply a pure walkable attachment probe to an object (room + ground + Z).
 * Does not slide, block, or fire OnBlocked — use after findWalkableAttachmentAt
 * or as part of teleport/placement.
 */
export function applyWalkableAttachment(
  object: GameObject,
  attachment: WalkableAttachment | undefined
): void {
  if(!object || !attachment) return;

  if(typeof object.attachToRoom === "function"){
    object.attachToRoom(attachment.room);
  }

  const cm =
    object.collisionContext ??
    object.collisionManager;
  if(cm){
    cm.groundFace = attachment.face;
    cm.lastGroundFace = attachment.face;
    if(typeof (attachment.face as { walkIndex?: number }).walkIndex === "number"){
      cm.surfaceId = (attachment.face as { walkIndex: number }).walkIndex;
    }
  }

  object.position.z = attachment.z;
  commitWorldTransform(object.container);
  object.markCollisionMatrixDirty?.("attachment");
}
