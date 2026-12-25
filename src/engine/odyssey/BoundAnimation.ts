import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import type { OdysseyController } from "@engine/odyssey/controllers/OdysseyController";
import { OrientationController } from "@engine/odyssey/controllers/OrientationController";
import { PositionController } from "@engine/odyssey/controllers/PositionController";
import type { IAnimatedModel, IAnimatedNode } from "@engine/odyssey/IAnimationTarget";
import type { AnimRun } from "@engine/odyssey/AnimRun";
import {
  BoundControllerKind,
  classifyControllerKind,
  isStatefulTransformController,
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
  /** Scale / Orientation impurities — keep wasOffscreen / live sample path. */
  statefulSample: boolean;
  /** Cached constant Position (x,y,z) when constant + TransformPos. */
  constPos?: Float32Array;
  /** Cached constant Orientation (x,y,z,w) when constant + TransformOri. */
  constOri?: Float32Array;
  /** Cached constant Scale scalar when constant + TransformScale. */
  constScale?: number;
  /** The curve a position key span follows (three points, then the rest position), once one is sampled. */
  curve?: Float64Array;
}

export interface BoundAnimationNode {
  target: IAnimatedNode | undefined;
  controllers: BoundController[];
  /** Dense index within BoundAnimation.nodes (pose buffer indexing). */
  nodeIndex: number;
  /**
   * Every controller applied is a stock position or orientation one, so the
   * manager can sample the keys itself instead of calling them.
   */
  plainTransform?: boolean;
  /**
   * plainTransform with no key left to the controllers (curved, or an
   * emitter's turn): a fading clip may be sampled so too. Falling back halfway
   * through such a node would blend the channels already done twice.
   */
  plainBlend?: boolean;
  /** The clip's {@link BoundAnimation.spans}. */
  spans: Float64Array;
}

/**
 * Doubles per controller in {@link BoundAnimation.spans}: the span of time
 * [0, 1) it holds for, how to sample it ([2], a SpanKind), its values at the
 * start [3..6], at the end or the change to it [7..10], and for a wide turn
 * the angle between them and its sine [11, 12].
 */
export const SPAN_STRIDE = 13;

export interface BoundAnimation {
  animation: OdysseyModelAnimation;
  nodes: BoundAnimationNode[];
  controllerCount: number;
  /**
   * The pair of keys each controller is between, worked out for sampling
   * (SPAN_STRIDE doubles at cursorIndex * SPAN_STRIDE; empty until sampled).
   * A pair lasts many frames, and depends on the keys and the time alone, so
   * every run of the clip on this model may use it.
   */
  spans: Float64Array;
}

export {
  BoundControllerKind,
  classifyControllerKind,
  isStatefulTransformController,
  isTransformKind,
};

const NO_SPANS = new Float64Array(0);

/** The controller samples as its class does (nothing overrides it). */
function isStock(controller: OdysseyController, prototype: OdysseyController): boolean {
  return controller.animate === prototype.animate && controller.setFrame === prototype.setFrame;
}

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
    return { animation, nodes, controllerCount: 0, spans: new Float64Array(0) };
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
        const statefulSample =
          !!controller && isStatefulTransformController(controller.type);
        const bc: BoundController = {
          controller,
          cursorIndex: cursorIndex++,
          valid,
          kind,
          constant,
          statefulSample,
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
        controllers.push(bc);
      }
    }
    const applied = controllers.filter((bc) => bc.valid);
    const plainTransform = applied.every(({ kind, controller }) =>
      (kind === BoundControllerKind.TransformPos && isStock(controller, PositionController.prototype)) ||
      (kind === BoundControllerKind.TransformOri && isStock(controller, OrientationController.prototype)));
    const plainBlend = plainTransform && !target?.emitter && !applied.some(({ controller }) => controller.data.some((key) => key.isBezier));
    nodes.push({ target, controllers: plainTransform ? applied : controllers, nodeIndex: i, plainTransform, plainBlend, spans: NO_SPANS });
  }

  const spans = new Float64Array(cursorIndex * SPAN_STRIDE);
  for(const node of nodes) node.spans = spans;
  return { animation, nodes, controllerCount: cursorIndex, spans };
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
