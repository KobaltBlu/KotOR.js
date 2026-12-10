/**
 * Works out which rooms can be seen from each room (the area's VIS) from the
 * doorways between them.
 *
 * Each doorway a room shares with the next is a portal. From a room you see
 * every room you can draw a straight line into, through the doorways in
 * between: across one doorway always, across several only when a single line
 * (seen from above) passes through every one of them. Rooms that have no
 * doorways at all (sky domes, backdrops, rooms nobody walks in) are seen from
 * every room, since nothing says where they are seen from.
 *
 * Height is left out, so a room seen past the top of a ramp is counted as
 * seen. That only ever adds rooms: a room drawn that couldn't be seen costs a
 * little time, a room left out that could be seen is a hole in the world.
 *
 * @file roomVisibility.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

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
}

export interface RoomVisibilityOptions {
  /** How many doorways a line may pass through, end to end. */
  maxDoorways?: number;
  /** How far (metres) a line may miss a doorway and still count as passing through it. */
  tolerance?: number;
  /** Whether a room lists itself. */
  includeSelf?: boolean;
  /** Whether rooms with no doorways are seen from every room. */
  unlinkedSeenFromAll?: boolean;
  /**
   * Whether a room also sees what the rooms next to it see. The camera
   * trails the player, so it is often still in the last room.
   */
  cameraReach?: boolean;
}

export const ROOM_VISIBILITY_DEFAULTS: Required<RoomVisibilityOptions> = {
  maxDoorways: 12,
  tolerance: 0.05,
  // The room you stand in is always drawn; the shipped areas don't list it.
  includeSelf: false,
  unlinkedSeenFromAll: true,
  cameraReach: true,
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
  const unlinked = rooms.map((_, i) => !linked[i].length);

  const direct = rooms.map((_, source) => {
    const seen = new Set<number>();
    if(o.includeSelf) seen.add(source);
    if(o.unlinkedSeenFromAll){
      // A room with no doorways sees, and is seen from, every room.
      unlinked.forEach((none, i) => { if((none || unlinked[source]) && i !== source) seen.add(i); });
    }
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

  return direct.map((seen, source) => {
    const out = new Set(seen);
    if(o.cameraReach){
      for(const portal of linked[source]){
        for(const other of direct[portal.to]){
          if(other !== source || o.includeSelf) out.add(other);
        }
      }
    }
    return [...out].sort((a, b) => a - b);
  });
}
