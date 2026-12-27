import { Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { hasClearWalkLine } from "@engine/pathfinding/walkLineClear";

/**
 * Smooths a route in three passes:
 *   2: split legs of 5 m or more into 1 m pieces
 *   3: skip ahead to the farthest point in clear reach, splitting each leg
 *      walked so the next look ahead starts 1 m further on
 *   4: skip ahead once more without splitting
 *
 * A pass may stop when its time runs out and carry on in a later frame.
 *
 * @file smoothNodeSelection.ts
 */

const DENSIFY_STEP = 1.0;
/** Shortest leg the first pass splits. */
const DENSIFY_MIN_COARSE = 5.0;
/** Shortest leg the later passes split; grid routes use it from the start. */
export const DENSIFY_MIN_FINE = 1.1;
/** Time one call may spend before it hands back to the next frame. */
export const SMOOTH_SELECTION_BUDGET_MS = 10;

export type SmoothSelectionStage = 2 | 3 | 4;

/** Where a pass stopped. */
export type SmoothSelectionResume = {
  stage: SmoothSelectionStage;
  /** Points the unfinished pass reads. */
  source: Vector3[];
  /** Points it has put out so far. */
  working: Vector3[];
  /** Index of the last source point it reached. */
  srcIndex: number;
  /** Points still to walk on the leg being split, nearest last. */
  densifyStack: Vector3[];
};

export type SmoothSelectionResult = {
  points: Vector3[];
  timedOut: boolean;
  resume?: SmoothSelectionResume;
};

export type DensifyRestartableResult = {
  points: Vector3[];
  timedOut: boolean;
  srcIndex: number;
  densifyStack: Vector3[];
  /** Points left on the stack; -1 once the pass is done. */
  densifyStackDepth: number;
};

/**
 * Line-of-sight answers keyed by the two point objects. Valid only while
 * nothing in the area moves, i.e. within one synchronous smoothing call.
 */
export type SmoothLosCache = Map<Vector3, Map<Vector3, boolean>>;

function cachedClearWalkLine(
  area: Area,
  a: Vector3,
  b: Vector3,
  owner: GameObject | undefined,
  cache: SmoothLosCache | undefined
): boolean {
  if(!cache) return hasClearWalkLine(area, a, b, owner);
  let row = cache.get(a);
  if(!row){
    row = new Map();
    cache.set(a, row);
  }
  let clear = row.get(b);
  if(clear === undefined){
    clear = hasClearWalkLine(area, a, b, owner);
    row.set(b, clear);
  }
  return clear;
}

/**
 * Points along from→to, farthest first: `to` itself, then one every `step`
 * back towards `from`.
 */
function splitLeg(from: Vector3, to: Vector3, length: number, step: number): Vector3[] {
  const stack = [to];
  for(let along = length - step; along > 1e-6; along -= step){
    stack.push(new Vector3().lerpVectors(from, to, along / length));
  }
  return stack;
}

type PassState = {
  out: Vector3[];
  index: number;
  stack: Vector3[];
  done: boolean;
};

type PassOptions = {
  /** Split legs at least this long; omit to leave legs whole. */
  splitFrom?: number;
  step?: number;
  /** Whether `b` can be reached from `a` in a straight line; omit to visit every point. */
  reaches?: (a: Vector3, b: Vector3) => boolean;
  shouldAbort?: () => boolean;
};

/** One smoothing pass over `source`, from `state` until done or out of time. */
function runPass(source: Vector3[], options: PassOptions, state?: Omit<PassState, "done">): PassState {
  const last = source.length - 1;
  const step = options.step ?? DENSIFY_STEP;
  const out = state ? state.out.slice() : [source[0]];
  let index = state?.index ?? 0;
  let stack = state ? state.stack.slice() : [];

  while(index < last || stack.length){
    const from = out[out.length - 1];
    let ahead = 0;
    if(options.reaches){
      for(let span = last - index; span > 0; span = span < 5 ? span - 1 : span >> 1){
        if(options.reaches(from, source[index + span])){
          ahead = span;
          break;
        }
      }
    }

    let next: Vector3;
    if(ahead){
      index += ahead;
      next = source[index];
      stack = [];
    }else if(stack.length){
      next = stack.pop()!;
    }else{
      next = source[++index];
    }

    if(options.splitFrom != null){
      const length = Math.hypot(next.x - from.x, next.y - from.y);
      if(length >= options.splitFrom){
        // Points already waiting beyond `next` stay below the new ones.
        stack.push(...splitLeg(from, next, length, step));
        next = stack.pop()!;
      }
    }
    out.push(next);

    if(options.shouldAbort?.() && (index < last || stack.length)){
      return { out, index, stack, done: false };
    }
  }
  return { out, index, stack, done: true };
}

/** Split every leg of at least `minLength` into `step` pieces. */
export function densifyPathPoints(
  points: Vector3[],
  step: number = DENSIFY_STEP,
  minLength: number = DENSIFY_MIN_FINE
): Vector3[] {
  return densifyPathPointsRestartable(points, step, minLength).points;
}

/** `densifyPathPoints` that can stop part-way along a leg and carry on later. */
export function densifyPathPointsRestartable(
  points: Vector3[],
  step: number = DENSIFY_STEP,
  minLength: number = DENSIFY_MIN_FINE,
  options: {
    shouldAbort?: () => boolean;
    working?: Vector3[];
    srcIndex?: number;
    densifyStack?: Vector3[];
    densifyStackDepth?: number;
  } = {}
): DensifyRestartableResult {
  if(points.length < 2){
    return { points, timedOut: false, srcIndex: 0, densifyStack: [], densifyStackDepth: -1 };
  }
  const pass = runPass(
    points,
    { splitFrom: minLength, step, shouldAbort: options.shouldAbort },
    options.working?.length
      ? { out: options.working, index: options.srcIndex ?? 0, stack: options.densifyStack ?? [] }
      : undefined
  );
  return {
    points: pass.out,
    timedOut: !pass.done,
    srcIndex: pass.index,
    densifyStack: pass.stack,
    densifyStackDepth: pass.done ? -1 : pass.stack.length,
  };
}

/**
 * Skip ahead to the farthest reachable point, over and over. Returns a new
 * array that may share points with the input. If aborted, the unvisited tail
 * is kept so the route stays connected.
 */
export function smoothSelectNodes(
  area: Area | undefined,
  points: Vector3[],
  owner?: GameObject,
  shouldAbort?: () => boolean,
  losCache?: SmoothLosCache
): Vector3[] {
  if(!area || points.length <= 2) return points;
  const pass = runPass(points, {
    reaches: (a, b) => cachedClearWalkLine(area, a, b, owner, losCache),
    shouldAbort,
  });
  return pass.done ? pass.out : withTail(points, pass);
}

/** What a stopped pass has so far, joined to the points it hasn't reached. */
function withTail(source: Vector3[], pass: PassState): Vector3[] {
  return [...pass.out, ...pass.stack.slice().reverse(), ...source.slice(pass.index + 1)];
}

export type SmoothSelectionOptions = {
  timeBudgetMs?: number;
  resume?: SmoothSelectionResume;
  /** Shortest leg the first pass splits. */
  coarseMinLength?: number;
};

/**
 * Run the three passes. With a time budget this may return early with
 * `timedOut` and a `resume` to hand to the next call.
 */
export function smoothSelectionRestartable(
  area: Area | undefined,
  points: Vector3[],
  owner?: GameObject,
  options: SmoothSelectionOptions = {}
): SmoothSelectionResult {
  if(!area || points.length <= 2){
    return { points, timedOut: false };
  }

  const budget = options.timeBudgetMs;
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const shouldAbort = budget != null
    ? (): boolean => budget >= 0 && (performance.now() - t0) >= budget
    : undefined;
  const losCache: SmoothLosCache = new Map();
  const reaches = (a: Vector3, b: Vector3) => cachedClearWalkLine(area, a, b, owner, losCache);
  const passes: Record<SmoothSelectionStage, PassOptions> = {
    2: { splitFrom: options.coarseMinLength ?? DENSIFY_MIN_COARSE, shouldAbort },
    3: { splitFrom: DENSIFY_MIN_FINE, reaches, shouldAbort },
    4: { reaches, shouldAbort },
  };

  const resume = options.resume;
  let source = resume?.source ?? points.map((p) => p.clone());
  let state = resume
    ? { out: resume.working, index: resume.srcIndex, stack: resume.densifyStack }
    : undefined;

  for(let stage = resume?.stage ?? 2; stage <= 4; stage++){
    const pass = runPass(source, passes[stage as SmoothSelectionStage], state);
    if(!pass.done){
      return {
        points: withTail(source, pass),
        timedOut: true,
        resume: {
          stage: stage as SmoothSelectionStage,
          source,
          working: pass.out,
          srcIndex: pass.index,
          densifyStack: pass.stack,
        },
      };
    }
    source = pass.out;
    state = undefined;
  }
  return { points: source, timedOut: false };
}

/** The three passes in one go, unless a time budget is set. */
export function smoothSelection(
  area: Area | undefined,
  points: Vector3[],
  owner?: GameObject,
  options?: SmoothSelectionOptions
): Vector3[] {
  return smoothSelectionRestartable(area, points, owner, options).points;
}
