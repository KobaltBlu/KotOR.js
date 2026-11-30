import { LIPObject } from "@core/resource/LIPObject";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";

/**
 * Minimal host surface for lip-sync playback against a loaded Odyssey model:
 * nodes by name and the clip map holding its 'talk' shapes.
 */
export interface LipSyncModelHost {
  nodes: Map<string, any>;
  /** The game's name for the model's clip map. */
  odysseyAnimationMap?: Map<string, any>;
  /** The model's clip map. */
  animationMap?: Map<string, any>;
  userData?: { gameObject?: { lipObject?: LIPObject | undefined } };
  /** When present, posed nodes are marked dirty here instead of updating their matrix directly. */
  animationManager?: { markNodeTransformDirty?: (node?: any) => void };
}

/**
 * Applies LIP keyframe shapes to a talking head model over time.
 * Parse/export stays on {@link LIPObject}; playback lives in the engine.
 *
 * `update` advances the LIP clock (game state) and poses the model; `pose`
 * only samples the current time onto a model, so any number of render
 * models can follow one clock.
 */
export class LipSyncPlayer {
  static update(lip: LIPObject, delta = 0, model: LipSyncModelHost | null | undefined): void {
    if (!model || !lip) {
      return;
    }

    if (lip.keyframes.length) {
      lip.anim ??= LipSyncPlayer.talkClip(model);
      LipSyncPlayer.pose(lip, model);
    }

    if (lip.elapsed >= lip.duration) {
      if (model.userData?.gameObject)
        model.userData.gameObject.lipObject = undefined;
    } else {
      lip.elapsed += delta;
    }
    lip.lastTime = lip.elapsed;
  }

  /**
   * Advance the LIP clock only (the model poses it itself, e.g.
   * GpuOdysseyModel.lip). Once it has played out, the owner's lipObject is
   * cleared.
   */
  static advance(lip: LIPObject, delta: number, owner?: { lipObject?: LIPObject | undefined } | null): void {
    if (!lip) return;
    if (lip.elapsed >= lip.duration) {
      if (owner && owner.lipObject === lip) owner.lipObject = undefined;
    } else {
      lip.elapsed += delta;
    }
    lip.lastTime = lip.elapsed;
  }

  /**
   * Pose a model's talk nodes for the LIP's current time, blending between
   * the surrounding keyframes' mouth shapes. Returns whether any node moved.
   */
  static pose(lip: LIPObject, model: LipSyncModelHost): boolean {
    if (!lip?.keyframes.length) return false;
    const anim = lip.anim ?? LipSyncPlayer.talkClip(model);
    if (!anim) return false;

    let lastFrame = 0;
    const framesLen = lip.keyframes.length;
    for (let f = 0; f < framesLen; f++) {
      if (lip.keyframes[f].time <= lip.elapsed) {
        lastFrame = f;
      }
    }

    let last = lip.keyframes[lastFrame];
    let next = lip.keyframes[lastFrame + 1];
    if (lastFrame + 1 >= lip.keyframes.length || last.time >= lip.elapsed) {
      next = lip.keyframes[0];
    }

    if (!last) {
      last = {
        uuid: '',
        time: 0,
        shape: 0
      };
    }

    let fl = Math.abs((lip.elapsed - last.time) / (next.time - last.time));
    if (fl == Infinity) fl = 1;
    if (isNaN(fl)) fl = 0;
    if (fl > 1) fl = 1;

    let posed = false;
    for (let i = 0; i < anim.nodes.length; i++) {
      const node = anim.nodes[i];
      const modelNode = model.nodes.get(node.name) ?? model.nodes.get(String(node.name).toLowerCase());
      if (typeof modelNode == 'undefined') continue;

      anim._position.x = anim._position.y = anim._position.z = 0;
      anim._quaternion.x = anim._quaternion.y = anim._quaternion.z = 0;
      anim._quaternion.w = 1;
      node.controllers.forEach((controller: any) => {
        let last_frame = controller.data[last.shape];
        let next_frame = controller.data[next.shape];
        if (!last_frame) {
          last_frame = controller.data[0];
        }
        if (!next_frame) {
          next_frame = controller.data[0];
        }

        // Only interpolate when a previous frame exists
        if (!last_frame) return;
        switch (controller.type) {
          case OdysseyModelControllerType.Position:
            if (modelNode.controllers?.get(OdysseyModelControllerType.Position)) {
              anim._position.copy(modelNode.controllers.get(OdysseyModelControllerType.Position).data[0] as any);
            }
            modelNode.position.copy(last_frame);
            modelNode.position.add(anim._position);
            modelNode.position.lerp(anim._position.add(next_frame), fl);
            break;
          case OdysseyModelControllerType.Orientation:
            modelNode.quaternion.copy(last_frame);
            modelNode.quaternion.slerp(anim._quaternion.copy(next_frame), fl);
            break;
        }
        if (typeof model.animationManager?.markNodeTransformDirty === 'function') {
          model.animationManager.markNodeTransformDirty(modelNode);
        } else {
          modelNode.updateMatrix();
        }
        posed = true;
      });
    }
    return posed;
  }

  private static talkClip(model: LipSyncModelHost): any {
    return (model.odysseyAnimationMap ?? model.animationMap)?.get('talk');
  }
}
