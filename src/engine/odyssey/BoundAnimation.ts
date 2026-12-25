import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import type { OdysseyController } from "@engine/odyssey/controllers/OdysseyController";
import type { IAnimatedModel, IAnimatedNode } from "@engine/odyssey/IAnimationTarget";
import type { AnimRun } from "@engine/odyssey/AnimRun";
import type { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import {
  BoundControllerKind,
  classifyControllerKind,
  isTransformKind,
} from "@engine/odyssey/BoundControllerKind";

export interface BoundController {
  controller: OdysseyController;
  /** Index into AnimRun.frameCursorArray. */
  cursorIndex: number;
  /** True when data.length === frameCount and the model applies this kind (validated at bind). */
  valid: boolean;
  kind: BoundControllerKind;
  /** frameCount === 1. */
  constant: boolean;
  /** Last value of a channel other than a transform. */
  channel?: AnimatedChannel;
  /** Cached constant Position (x,y,z) when constant + TransformPos. */
  constPos?: Float32Array;
  /** Cached constant Orientation (x,y,z,w) when constant + TransformOri. */
  constOri?: Float32Array;
  /** Cached constant Scale scalar when constant + TransformScale. */
  constScale?: number;
}

/**
 * What a colour, light, material or particle value of a node was last set to,
 * shared by every clip that keys it so that one clip can blend from another.
 */
export interface AnimatedChannel {
  /** Set at full weight: the keys it lay between (read only if a blend needs it). */
  last?: IOdysseyControllerFrameGeneric;
  next?: IOdysseyControllerFrameGeneric;
  fl: number;
  /** Set by a blend: the value itself. */
  mixed?: IOdysseyControllerFrameGeneric;
}

export interface BoundAnimationNode {
  target: IAnimatedNode | undefined;
  /** Size of the clip's movements on this node ({@link IAnimatedModel.positionScaleFor}). */
  positionScale: number;
  controllers: BoundController[];
  /** Dense index within BoundAnimation.nodes (pose buffer indexing). */
  nodeIndex: number;
}

export interface BoundAnimation {
  animation: OdysseyModelAnimation;
  nodes: BoundAnimationNode[];
  controllerCount: number;
}

export {
  BoundControllerKind,
  classifyControllerKind,
  isTransformKind,
};

/**
 * Resolve anim nodes → model targets and assign dense cursor indexes.
 * Model-specific: targets belong to one IAnimatedModel instance.
 */
export function bindAnimation(
  model: IAnimatedModel,
  animation: OdysseyModelAnimation
): BoundAnimation {
  const nodes: BoundAnimationNode[] = [];
  let cursorIndex = 0;

  if(!animation?.nodes){
    return { animation, nodes, controllerCount: 0 };
  }

  for(let i = 0, nl = animation.nodes.length; i < nl; i++){
    const node = animation.nodes[i] as OdysseyModelAnimationNode;
    let target: IAnimatedNode | undefined;
    if(typeof node.nodeNumber === "number" && node.nodeNumber >= 0){
      target = model.nodesById?.[node.nodeNumber];
    }
    if(!target){
      target = model.nodes.get(node.name);
    }

    const controllers: BoundController[] = [];
    if(node.controllers){
      for(const c of node.controllers){
        const controller = c[1] as OdysseyController;
        const kind = classifyControllerKind(controller, node.nodeType ?? 0);
        const valid =
          !!controller &&
          Array.isArray(controller.data) &&
          controller.data.length === controller.frameCount &&
          (model.appliesControllerKind?.(kind, target) ?? true);
        const constant = !!controller && controller.frameCount === 1;
        const bc: BoundController = {
          controller,
          cursorIndex: cursorIndex++,
          valid,
          kind,
          constant,
        };
        if(constant && valid && controller.data[0] && isTransformKind(kind)){
          const d = controller.data[0] as {
            x?: number; y?: number; z?: number; w?: number; value?: number;
          };
          if(kind === BoundControllerKind.TransformPos){
            bc.constPos = new Float32Array([
              d.x ?? 0,
              d.y ?? 0,
              d.z ?? 0,
            ]);
          }else if(kind === BoundControllerKind.TransformOri){
            bc.constOri = new Float32Array([
              d.x ?? 0,
              d.y ?? 0,
              d.z ?? 0,
              d.w ?? 1,
            ]);
          }else if(kind === BoundControllerKind.TransformScale){
            bc.constScale = typeof d.value === "number" ? d.value : 1;
          }
        }
        if(valid && target && !isTransformKind(kind)) bc.channel = channelOf(target, controller.type);
        controllers.push(bc);
      }
    }
    nodes.push({
      target,
      controllers,
      nodeIndex: i,
      positionScale: model.positionScaleFor?.(animation, target) ?? 1,
    });
  }

  return { animation, nodes, controllerCount: cursorIndex };
}

/** The node's shared channel for a controller, resting at the value the model file gives it. */
function channelOf(node: IAnimatedNode, type: number): AnimatedChannel {
  const channels = (node.animatedChannels ??= new Map());
  let channel = channels.get(type);
  if(!channel){
    const rest = node.controllers?.get(type)?.data?.[0];
    channel = { last: rest, next: rest, fl: 0 };
    channels.set(type, channel);
  }
  return channel;
}

/** Ensure run has an Int32Array sized for the bound animation. */
export function ensureRunFrameCursorArray(
  run: AnimRun,
  bound: BoundAnimation
): Int32Array {
  if(
    run.boundAnimation === bound &&
    run.frameCursorArray &&
    run.frameCursorArray.length === bound.controllerCount
  ){
    return run.frameCursorArray;
  }
  run.boundAnimation = bound;
  run.frameCursorArray = new Int32Array(bound.controllerCount);
  return run.frameCursorArray;
}

/**
 * Ensure a legacy animLoop state has a typed cursor array for a bound clip.
 */
export function ensureStateFrameCursorArray(
  state: {
    boundAnimation?: BoundAnimation | unknown;
    frameCursorArray?: Int32Array;
  },
  bound: BoundAnimation
): Int32Array {
  if(
    state.boundAnimation === bound &&
    state.frameCursorArray &&
    state.frameCursorArray.length === bound.controllerCount
  ){
    return state.frameCursorArray;
  }
  state.boundAnimation = bound;
  state.frameCursorArray = new Int32Array(bound.controllerCount);
  return state.frameCursorArray;
}
