import type { GameObject } from "@engine/module/game-object/GameObject";
import { PathPoint } from "@engine/pathfinding/PathPoint";
import { PathPointDfsTransTable } from "@engine/pathfinding/PathPointDfsTransTable";

/**
 * Approximate PathPointDFSearch + GenerateSuccessors.
 *
 * Goal-ordered DFS with iterative cost budget (path-point DFS)
 * and TransTable pruning. Wall-clock time slice matches engine behavior return-1;
 * continuation reuses TransTable + cost budget (state/state) — 
 * does not save the mid-DFS call stack.
 *
 * @file pathPointDfs.ts
 */

export type PathPointDfsEdgeEval = {
  /** Edge cost; < 0 = blocked (skip). */
  cost: number;
};

export type PathPointDfsResult = {
  ok: boolean;
  /** The goal, or the nearest point reached when the search ran out of time. */
  end?: PathPoint;
  visits: number;
  /** True when wall-clock budget expired before a full solution (return 1). */
  timedOut?: boolean;
  /** TransTable to reuse on the next frame. */
  transTable?: PathPointDfsTransTable;
  /** Cost budget to continue deepening from. */
  costBudget?: number;
};

type Successor = {
  node: PathPoint;
  cost: number;
  h: number;
};

const MAX_VISITS = 0xfff;
/** TSL gives up on a route that needs more path points than this; K1 has no limit. */
export const TSL_MAX_ROUTE_POINTS = 51;
/** Default sync budget — enough for typical areas without hitching the frame. */
const DEFAULT_TIME_BUDGET_MS = 12;

/**
 * Run PathPoint DFS from origin toward destination.
 * `evaluateEdge` should mirror GenerateSuccessors LOS / creature detour / static walk blockers.
 */
export function pathPointDfsSearch(options: {
  origin: PathPoint;
  destination: PathPoint;
  owner?: GameObject;
  evaluateEdge: (from: PathPoint, to: PathPoint) => PathPointDfsEdgeEval;
  /**
   * Wall-clock ms budget (path-point DFS high-res timer).
   * 0 = unlimited; omit = DEFAULT_TIME_BUDGET_MS.
   */
  timeBudgetMs?: number;
  /** Reuse TransTable from a prior timed-out search (same endpoints). */
  transTable?: PathPointDfsTransTable;
  /** Resume cost-budget deepening from a prior timed-out search. */
  costBudget?: number;
  /**
   * Most path points a route may hold between origin and destination, the
   * point next to the destination not counted. Needing more ends the search.
   */
  maxRoutePoints?: number;
}): PathPointDfsResult {
  const origin = options.origin;
  const destination = options.destination;
  const table = options.transTable ?? new PathPointDfsTransTable();
  const resumeTable = !!options.transTable;

  if(!origin || !destination){
    return { ok: false, visits: 0 };
  }
  if(origin === destination){
    return { ok: true, end: destination, visits: 0 };
  }

  const timeBudgetMs = options.timeBudgetMs === undefined
    ? DEFAULT_TIME_BUDGET_MS
    : options.timeBudgetMs;
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const timedOut = (): boolean => {
    if(timeBudgetMs <= 0) return false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return (now - t0) >= timeBudgetMs;
  };

  const goalDist0 = origin.vector.distanceTo(destination.vector);
  const budgetStep = Math.max(0.5, goalDist0 * 0.25);
  let budget = options.costBudget ?? (budgetStep + 10);

  const maxRoutePoints = options.maxRoutePoints ?? Infinity;

  let bestEnd: PathPoint | undefined;
  let bestDist = Infinity;
  let totalVisits = 0;
  let foundGoal = false;
  let hitTimeLimit = false;

  if(!resumeTable){
    table.reset();
  }

  // Deepen until the goal is found, a round overflows its visit or depth
  // limit, or the time slice runs out (the caller resumes from the budget). A
  // goal a short way off in a straight line can need a long walk round (a
  // console behind a wall, reached through a door), so there is no round cap.
  for(;;){
    if(timedOut()){
      hitTimeLimit = true;
      break;
    }

    let visits = 0;
    let abort = false;
    // Whether this round's budget stopped any branch; if none, a bigger
    // budget reaches nothing new.
    let budgetCut = false;
    const onPath = new Set<PathPoint>();

    const dfs = (node: PathPoint, gCost: number, remaining: number, depth: number): boolean => {
      if(timedOut()){
        hitTimeLimit = true;
        abort = true;
        return false;
      }

      visits++;
      totalVisits++;
      if(visits > MAX_VISITS){
        abort = true;
        return false;
      }

      const distGoal = node.vector.distanceTo(destination.vector);
      if(distGoal < bestDist){
        bestDist = distGoal;
        bestEnd = node;
      }

      if(node === destination || distGoal < 1e-4){
        foundGoal = true;
        return true;
      }

      if(remaining < distGoal){
        budgetCut = true;
        return false;
      }

      const px = node.vector.x;
      const py = node.vector.y;
      // The walker's own spot stays out of the table: standing right on a path
      // point, it would rule that point out.
      if(depth > 0 && table.shouldPrune(px, py, gCost, remaining)){
        return false;
      }

      if(depth > maxRoutePoints && !node.connections?.includes(destination)){
        abort = true;
        return false;
      }

      const successors = generateSuccessors(
        node,
        destination,
        options.evaluateEdge,
        () => {
          if(timedOut()){
            hitTimeLimit = true;
            abort = true;
            return true;
          }
          return false;
        }
      );
      if(depth > 0) table.put(px, py, gCost, remaining);

      onPath.add(node);
      for(let i = 0; i < successors.length; i++){
        if(abort) break;
        const s = successors[i];
        if(onPath.has(s.node)) continue;
        s.node.parent = node;
        if(dfs(s.node, gCost + s.cost, remaining - s.cost, depth + 1)){
          onPath.delete(node);
          return true;
        }
      }
      onPath.delete(node);
      return false;
    };

    origin.parent = undefined;
    if(dfs(origin, 0, budget, 0)){
      const end = foundGoal && (destination.parent != null || destination === origin)
        ? destination
        : (bestEnd ?? destination);
      return {
        ok: true,
        end,
        visits: totalVisits,
        timedOut: false,
      };
    }

    if(abort && !hitTimeLimit) break;
    if(hitTimeLimit) break;
    if(!budgetCut) break;
    budget += budgetStep;
  }

  return {
    ok: false,
    end: bestEnd,
    visits: totalVisits,
    timedOut: hitTimeLimit,
    transTable: hitTimeLimit ? table : undefined,
    costBudget: hitTimeLimit ? budget + budgetStep : undefined,
  };
}

/**
 * Connected points with their edge costs, nearest to the goal first.
 * `shouldAbort` is checked between neighbor evals so a single expansion cannot
 * blow past the wall-clock slice (timeBudgetMs).
 */
function generateSuccessors(
  node: PathPoint,
  destination: PathPoint,
  evaluateEdge: (from: PathPoint, to: PathPoint) => PathPointDfsEdgeEval,
  shouldAbort?: () => boolean
): Successor[] {
  const neighbors = node.connections;
  if(!neighbors?.length) return [];

  const out: Successor[] = [];
  for(let i = 0; i < neighbors.length; i++){
    if(shouldAbort?.()) break;
    const neighbor = neighbors[i];
    if(!neighbor || neighbor === node) continue;
    const evaled = evaluateEdge(node, neighbor);
    if(evaled.cost < 0) continue;
    out.push({
      node: neighbor,
      cost: evaled.cost,
      h: neighbor.vector.distanceTo(destination.vector),
    });
  }

  // insertion-sort: lower goal heuristic first (DFS tries closest first)
  out.sort((a, b) => a.h - b.h);
  return out;
}
