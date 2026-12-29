import { Quaternion, Vector3 } from "@math";
import { LIPObject } from "@core/resource/LIPObject";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";

const LIP_SHAPES = 16;
const _lastShape = new Quaternion();
const _nextShape = new Quaternion();
const _key = new Quaternion();

const _restPosition = new Vector3();
const _restQuaternion = new Quaternion();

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
  animationManager?: {
    markNodeTransformDirty?: (node?: any) => void;
    /** The nodes a clip's bones move on this model; by name without it. */
    boundAnimation?: (clip: any) => { nodes: readonly { source: any; target: any }[] };
  };
}

/** Seconds the last mouth shape takes to ease away once a line is over. */
export const LIP_FADE_OUT = 0.5;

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
   * GpuOdysseyModel.lip). Once it has played out and its last shape has eased
   * away, the owner's lipObject is cleared.
   */
  static advance(lip: LIPObject, delta: number, owner?: { lipObject?: LIPObject | undefined } | null): void {
    if (!lip) return;
    if (lip.elapsed >= lip.duration + LIP_FADE_OUT) {
      if (owner && owner.lipObject === lip) owner.lipObject = undefined;
    } else {
      lip.elapsed += delta;
    }
    lip.lastTime = lip.elapsed;
  }

  /**
   * Pose a model's talk nodes for the LIP's current time, blending between
   * the surrounding keyframes' mouth shapes. Past the end the last shape
   * is held and eases into the pose the nodes already have. Returns whether any node moved.
   */
  static pose(lip: LIPObject, model: LipSyncModelHost): boolean {
    if (!lip?.keyframes.length) return false;
    const anim = lip.anim ?? LipSyncPlayer.talkClip(model);
    if (!anim) return false;

    const weight = Math.min(1, Math.max(0, 1 - (lip.elapsed - lip.duration) / LIP_FADE_OUT));
    if (weight <= 0) return false;
    const elapsed = Math.min(lip.elapsed, lip.duration);

    let lastFrame = 0;
    const framesLen = lip.keyframes.length;
    for (let f = 0; f < framesLen; f++) {
      if (lip.keyframes[f].time <= elapsed) {
        lastFrame = f;
      }
    }

    let last = lip.keyframes[lastFrame];
    let next = lip.keyframes[lastFrame + 1];
    if (lastFrame + 1 >= lip.keyframes.length || last.time >= elapsed) {
      next = lip.keyframes[0];
    }

    if (!last) {
      last = {
        uuid: '',
        time: 0,
        shape: 0
      };
    }

    let fl = Math.abs((elapsed - last.time) / (next.time - last.time));
    if (fl == Infinity) fl = 1;
    if (isNaN(fl)) fl = 0;
    if (fl > 1) fl = 1;

    let posed = false;
    const bound = model.animationManager?.boundAnimation?.(anim).nodes;
    const count = (bound ?? anim.nodes).length;
    for (let i = 0; i < count; i++) {
      const node = bound ? bound[i].source : anim.nodes[i];
      const modelNode = bound ? bound[i].target : model.nodes.get(node.name) ?? model.nodes.get(String(node.name).toLowerCase());
      if (typeof modelNode == 'undefined') continue;

      anim._position.x = anim._position.y = anim._position.z = 0;
      anim._quaternion.x = anim._quaternion.y = anim._quaternion.z = 0;
      anim._quaternion.w = 1;
      node.controllers.forEach((controller: any) => {
        if (!controller.data?.length) return;
        const rotates = controller.type === OdysseyModelControllerType.Orientation;
        const last_frame = LipSyncPlayer.sampleShape(controller.data, last.shape, anim.length, rotates, _lastShape);
        const next_frame = LipSyncPlayer.sampleShape(controller.data, next.shape, anim.length, rotates, _nextShape);
        switch (controller.type) {
          case OdysseyModelControllerType.Position:
            if (weight < 1) _restPosition.copy(modelNode.position);
            if (modelNode.controllers?.get(OdysseyModelControllerType.Position)) {
              anim._position.copy(modelNode.controllers.get(OdysseyModelControllerType.Position).data[0] as any);
            }
            modelNode.position.set(last_frame.x, last_frame.y, last_frame.z);
            modelNode.position.add(anim._position);
            anim._position.x += next_frame.x;
            anim._position.y += next_frame.y;
            anim._position.z += next_frame.z;
            modelNode.position.lerp(anim._position, fl);
            if (weight < 1) modelNode.position.lerp(_restPosition, 1 - weight);
            break;
          case OdysseyModelControllerType.Orientation:
            if (weight < 1) _restQuaternion.copy(modelNode.quaternion);
            modelNode.quaternion.copy(last_frame);
            modelNode.quaternion.slerp(anim._quaternion.copy(next_frame), fl);
            if (weight < 1) modelNode.quaternion.slerp(_restQuaternion, 1 - weight);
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

  /**
   * The talk clip holds the sixteen mouth shapes one after another. A shape is
   * the clip at that sixteenth of its length, between two keys where it falls so.
   */
  private static sampleShape(keys: any[], shape: number, length: number, rotates: boolean, out: Quaternion): Quaternion {
    const time = (shape + 1) / LIP_SHAPES * length;
    let i = 0;
    while (i + 1 < keys.length && keys[i + 1].time <= time) i++;
    const from = keys[i];
    const to = keys[i + 1];
    out.set(from.x, from.y, from.z, rotates ? from.w : 0);
    if (!to || time <= from.time) return out;
    const t = (time - from.time) / (to.time - from.time);
    if (rotates) return out.slerp(_key.set(to.x, to.y, to.z, to.w), t);
    return out.set(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, from.z + (to.z - from.z) * t, 0);
  }

  /** The games play a lip file only when its keys run from the very start to the end. */
  static isComplete(lip: LIPObject): boolean {
    const keys = lip?.keyframes;
    if (!keys?.length) return false;
    const end = keys[keys.length - 1].time / lip.duration;
    return keys[0].time === 0 && end >= 0.99999 && end < 1.00001;
  }

  private static talkClip(model: LipSyncModelHost): any {
    return (model.odysseyAnimationMap ?? model.animationMap)?.get('talk');
  }
}
