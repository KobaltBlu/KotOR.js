import { EngineMode } from "@engine/enums/engine/EngineMode";
import { isAnimation2DAFlagSet } from "@engine/module/animation/animation2daFlag";
import {
  applyWorldOriginPose,
  beginWorldSpaceAnimationPose,
  endWorldSpaceAnimationPose,
  type WorldSpaceAnimationPose,
} from "@engine/module/animation/worldSpaceDialogAnimation";
import type { OdysseyModelAnimation } from "@engine/odyssey";
import type { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { markWorldMatrixDirty } from "@engine/render/worldMatrix";
import type { SWAnimation } from "@engine/rules/SWAnimation";
import type { Node } from "@gpu/scene/Node";

/** What a placeable in a conversation needs to play the clips its lines list. */
export interface DialogAnimatedPlaceable {
  model: GpuOdysseyModel;
  container: Node;
  dialogAnimation: { animation: OdysseyModelAnimation; data: SWAnimation; started: boolean } | null;
  worldSpaceAnimationPose?: WorldSpaceAnimationPose;
  animStateInfo: { started: boolean };
}

/**
 * Play the clip a conversation gave a placeable, until it ends, a line leaves
 * the placeable out or the conversation closes. After that the placeable goes
 * back to the pose of its own state.
 * @returns whether the clip has the model to itself
 */
export function updatePlaceableDialogAnimation(host: DialogAnimatedPlaceable, mode: EngineMode): boolean {
  const dialog = host.dialogAnimation;
  if(!dialog) return false;

  const { model } = host;
  if(mode === EngineMode.DIALOG && !dialog.started){
    stopWorldSpacePose(host);
    model.playAnimation(dialog.animation, isAnimation2DAFlagSet(dialog.data.looping));
    dialog.started = true;
    if((dialog.data as { worldSpace?: boolean }).worldSpace){
      host.worldSpaceAnimationPose = beginWorldSpaceAnimationPose(model, dialog.animation);
      model.animationManager.completeBaseBlend();
      applyWorldOriginPose(model, host.container);
      markWorldMatrixDirty(host.container);
    }
    return true;
  }

  if(mode === EngineMode.DIALOG && model.animationManager.currentAnimation === dialog.animation) return true;
  endPlaceableDialogAnimation(host);
  return false;
}

/** Take a placeable out of its conversation clip and have its own state's animation start again. */
export function endPlaceableDialogAnimation(host: DialogAnimatedPlaceable): void {
  const dialog = host.dialogAnimation;
  if(!dialog) return;
  host.dialogAnimation = null;
  if(!dialog.started) return;
  stopWorldSpacePose(host);
  host.animStateInfo.started = false;
}

/** Stand the model back where the placeable is, with none of the clip's area coordinates left on its nodes. */
function stopWorldSpacePose(host: DialogAnimatedPlaceable): void {
  const pose = host.worldSpaceAnimationPose;
  if(!pose) return;
  host.worldSpaceAnimationPose = undefined;
  endWorldSpaceAnimationPose(host.model, pose);
  host.model.animationManager.resetNodesKeyedBy(pose.animation as OdysseyModelAnimation);
  markWorldMatrixDirty(host.container);
}
