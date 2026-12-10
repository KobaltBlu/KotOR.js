/**
 * Works out which rooms can be seen from each room (the area's VIS), made to
 * match the VIS files the game ships as closely as the rooms allow.
 *
 * Two tests decide it:
 *
 * - Doorways: each doorway two rooms share is a portal. A room is in view
 *   through the doorways when one straight line, seen from above, passes
 *   through every doorway between them.
 * - Geometry: from points on a room's floor, at standing and camera height,
 *   rays reach some part of the other room past every room's walls.
 *
 * A room sees the rooms it shares a doorway with, and any room that both
 * tests agree on. A room with no doorways (a sky dome, a backdrop, a room
 * nobody walks into) is seen where its geometry is in sight from a room within
 * ten metres, or where the two rooms overlap. Everything is seen both ways.
 *
 * Checked against every area of both games, this agrees with the shipped
 * files on four out of five links, about as well as anything these rooms tell
 * us can: the shipped files were partly made by hand. Without geometry (no
 * room models loaded) the doorways decide alone, and rooms with no doorways
 * are seen from everywhere.
 *
 * @file roomVisibility.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { boundsGap, RoomSightlines, soupBounds, type TriangleSoup } from "@apps/forge/module-editor/room/roomSightlines";

export interface Point2 { x: number; y: number }

/** One doorway out of a room: an edge of its walkmesh, and the room it opens into. */
export interface VisDoorway {
  start: Point2;
  end: Point2;
  /** Index of the room it opens into; below zero for none. */
  joins: number;
}

export interface VisRoom {
  /** Every doorway out of the room. */
  doorways: VisDoorway[];
  /** The room's drawn triangles in world space, nine floats each. */
  geometry?: TriangleSoup;
  /** The room's walkable floor triangles in world space, nine floats each. */
  floor?: TriangleSoup;
}

export interface RoomVisibilityOptions {
  /** How many doorways a line may pass through, end to end. */
  maxDoorways?: number;
  /** How far (metres) a line may miss a doorway and still count as passing through it. */
  tolerance?: number;
  /** Whether a room lists itself. */
  includeSelf?: boolean;
  /** How near (metres) a room with no doorways must be to a room that has it in sight. */
  doorlessReach?: number;
}

export const ROOM_VISIBILITY_DEFAULTS: Required<RoomVisibilityOptions> = {
  maxDoorways: 12,
  tolerance: 0.05,
  // The room you stand in is always drawn; the shipped areas don't list it.
  includeSelf: false,
  doorlessReach: 10,
};

/** A doorway from one room into another, its edges joined into one segment. */
interface Portal {
  to: number;
  a: Point2;
  b: Point2;
}

/** How near two edge ends must be to count as one corner. */
const JOIN_DISTANCE = 0.05;
/** Work allowed per room before the search stops going deeper (very large areas). */
const STEP_BUDGET = 200000;

/**
 * A room's doorways into each other room. A doorway is often several edges
 * in a row; those that touch are joined, and the group stands for the line
 * between its two furthest ends.
 */
function roomPortals(room: VisRoom, roomCount: number, self: number): Portal[] {
  const byRoom = new Map<number, VisDoorway[]>();
  for(const doorway of room.doorways){
    if(doorway.joins < 0 || doorway.joins >= roomCount || doorway.joins === self) continue;
    let list = byRoom.get(doorway.joins);
    if(!list) byRoom.set(doorway.joins, list = []);
    list.push(doorway);
  }
  const portals: Portal[] = [];
  for(const [to, edges] of byRoom){
    const parent = edges.map((_, i) => i);
    const find = (i: number): number => parent[i] === i ? i : (parent[i] = find(parent[i]));
    const near = (p: Point2, q: Point2) => Math.hypot(p.x - q.x, p.y - q.y) <= JOIN_DISTANCE;
    for(let i = 0; i < edges.length; i++){
      for(let j = i + 1; j < edges.length; j++){
        const e = edges[i], f = edges[j];
        if(near(e.start, f.start) || near(e.start, f.end) || near(e.end, f.start) || near(e.end, f.end)){
          parent[find(i)] = find(j);
        }
      }
    }
    const groups = new Map<number, Point2[]>();
    edges.forEach((edge, i) => {
      const root = find(i);
      let points = groups.get(root);
      if(!points) groups.set(root, points = []);
      points.push(edge.start, edge.end);
    });
    for(const points of groups.values()){
      let a = points[0], b = points[1], best = -1;
      for(let i = 0; i < points.length; i++){
        for(let j = i + 1; j < points.length; j++){
          const d = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
          if(d > best){ best = d; a = points[i]; b = points[j]; }
        }
      }
      portals.push({ to, a, b });
    }
  }
  return portals;
}

/** Which side of the line through p and q the point r lies, scaled to metres. */
function side(p: Point2, q: Point2, length: number, r: Point2): number {
  return ((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) / length;
}

/** Whether the line through p and q passes through every portal, missing each by no more than `tolerance`. */
function lineCrossesAll(p: Point2, q: Point2, portals: Portal[], tolerance: number): boolean {
  const length = Math.hypot(q.x - p.x, q.y - p.y);
  if(length < 1e-6) return false;
  for(const portal of portals){
    const sa = side(p, q, length, portal.a);
    const sb = side(p, q, length, portal.b);
    if(Math.min(sa, sb) > tolerance || Math.max(sa, sb) < -tolerance) return false;
  }
  return true;
}

/**
 * Whether one straight line passes through every portal. When any such line
 * exists, one runs through two of the portals' ends, so only those are tried.
 */
function oneLineThrough(portals: Portal[], tolerance: number): boolean {
  if(portals.length <= 1) return true;
  const ends: Point2[] = [];
  for(const portal of portals) ends.push(portal.a, portal.b);
  for(let i = 0; i < ends.length; i++){
    for(let j = i + 1; j < ends.length; j++){
      if(lineCrossesAll(ends[i], ends[j], portals, tolerance)) return true;
    }
  }
  return false;
}

/**
 * For each room, the indices of the rooms seen from it, in room order.
 */
export function computeRoomVisibility(rooms: VisRoom[], options: RoomVisibilityOptions = {}): number[][] {
  const o = { ...ROOM_VISIBILITY_DEFAULTS, ...options };
  const count = rooms.length;
  const portals = rooms.map((room, i) => roomPortals(room, count, i));
  // A doorway only counts once both rooms open into each other; a one-way
  // edge (a seam walled off on the other side) is no window.
  const linked = portals.map((list, i) => list.filter((portal) => portals[portal.to].some((back) => back.to === i)));
  const neighbours = linked.map((list) => new Set(list.map((portal) => portal.to)));

  // Rooms in view through the doorways.
  const throughDoorways = rooms.map((_, source) => {
    const seen = new Set<number>();
    let steps = 0;
    const onPath = new Set<number>([source]);
    const chain: Portal[] = [];
    const walk = (room: number) => {
      if(chain.length >= o.maxDoorways || steps > STEP_BUDGET) return;
      for(const portal of linked[room]){
        if(onPath.has(portal.to)) continue;
        steps++;
        chain.push(portal);
        if(oneLineThrough(chain, o.tolerance)){
          seen.add(portal.to);
          onPath.add(portal.to);
          walk(portal.to);
          onPath.delete(portal.to);
        }
        chain.pop();
      }
    };
    walk(source);
    return seen;
  });

  const hasGeometry = rooms.some((room) => room.geometry?.length);
  const sight = hasGeometry ? new RoomSightlines(rooms) : undefined;
  const bounds = rooms.map((room) => soupBounds(room.geometry));

  const sees = (a: number, b: number): boolean => {
    if(neighbours[a].has(b)) return true;
    if(linked[a].length && linked[b].length){
      if(!throughDoorways[a].has(b) && !throughDoorways[b].has(a)) return false;
      return !sight || sight.seesEither(a, b);
    }
    // One of the two has no doorways.
    if(!sight) return true;
    const gap = boundsGap(bounds[a], bounds[b]);
    if(gap === 0) return true;
    return gap < o.doorlessReach && sight.seesEither(a, b);
  };

  const out = rooms.map((): number[] => []);
  for(let a = 0; a < count; a++){
    if(o.includeSelf) out[a].push(a);
    for(let b = a + 1; b < count; b++){
      if(sees(a, b)){
        out[a].push(b);
        out[b].push(a);
      }
    }
  }
  return out.map((list) => list.sort((x, y) => x - y));
}
