/**
 * Which room each room walkmesh's doorways open into, worked out from where
 * the rooms sit rather than stored.
 *
 * A room walkmesh's outer edges each carry a transition: -1 for a wall, or
 * the index (in the area's room list, the LYT order) of the room you walk
 * into across it. Those indices only hold in the area the room was built
 * for. Here a doorway (an edge that opens into some room in the walkmesh as
 * shipped) opens into whichever room has a doorway lying along it now, and
 * is walled off when none does. Edges that were walls stay walls: the
 * shipped areas wall off some seams between rooms on purpose.
 *
 * Checked against every shipped K1 area: this gives back each transition
 * the game ships, except in cutscene areas whose borrowed rooms point at
 * rooms they don't have.
 *
 * @file roomLinks.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type * as KotOR from "@apps/forge/KotOR";

/** How far apart (metres, across the floor) two doorway edges may lie and still meet. */
export const DOORWAY_TOLERANCE = 0.1;
/** How far apart in height two doorway edges may lie and still meet. */
const DOORWAY_HEIGHT_TOLERANCE = 0.6;

export interface Vec3 { x: number; y: number; z: number }

export interface LinkRoom {
  walkmesh: KotOR.OdysseyWalkMesh | undefined;
  /** Doorway edges, by their two vertex indices (see `doorwayKey`). */
  doorways: ReadonlySet<string>;
  /** Added to the walkmesh's vertices to place it (a room being dragged); none when it is baked in. */
  offset?: Vec3;
}

export interface DoorwayEdge {
  room: number;
  /** The edge's key in its walkmesh's edge map. */
  edgeIndex: number;
  start: Vec3;
  end: Vec3;
  /** The room it opens into, or -1 when nothing is there. */
  joins: number;
}

export interface RoomLinkResult {
  doorways: DoorwayEdge[];
  /** Per room, the edges whose transition changes: edge index → new transition. */
  changes: Map<number, number>[];
}

/** An edge's doorway key: its two vertex indices, low first. */
export function doorwayKey(a: number, b: number): string {
  return a < b ? `${a}_${b}` : `${b}_${a}`;
}

/** The doorways a walkmesh has as it stands: the edges that open into some room. */
export function walkmeshDoorways(walkmesh: KotOR.OdysseyWalkMesh | undefined): Set<string> {
  const out = new Set<string>();
  for(const edge of walkmesh?.edges?.values?.() ?? []){
    if(edge.transition >= 0) out.add(doorwayKey(edge.vertIdx1, edge.vertIdx2));
  }
  return out;
}

function onSegment(p: Vec3, a: Vec3, b: Vec3, tolerance: number): boolean {
  const abx = b.x - a.x, aby = b.y - a.y;
  const length2 = abx * abx + aby * aby;
  const s = length2 > 0 ? ((p.x - a.x) * abx + (p.y - a.y) * aby) / length2 : 0;
  if(s < -0.001 || s > 1.001) return false;
  const x = a.x + abx * s, y = a.y + aby * s, z = a.z + (b.z - a.z) * s;
  return Math.hypot(p.x - x, p.y - y) <= tolerance && Math.abs(p.z - z) <= DOORWAY_HEIGHT_TOLERANCE;
}

/** Whether doorway `edge` lies along the doorways in `others` (both ends and its middle on them). */
function liesAlong(edge: DoorwayEdge, others: DoorwayEdge[], tolerance: number): boolean {
  const middle = { x: (edge.start.x + edge.end.x) / 2, y: (edge.start.y + edge.end.y) / 2, z: (edge.start.z + edge.end.z) / 2 };
  const on = (p: Vec3) => others.some((other) => onSegment(p, other.start, other.end, tolerance));
  return on(edge.start) && on(edge.end) && on(middle);
}

/**
 * Every room's doorways, where each opens now, and the transition changes
 * that would make each walkmesh say so.
 */
export function linkRooms(rooms: LinkRoom[], tolerance = DOORWAY_TOLERANCE): RoomLinkResult {
  const byRoom: DoorwayEdge[][] = rooms.map((): DoorwayEdge[] => []);
  const bounds = rooms.map(() => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }));
  rooms.forEach((room, index) => {
    const wok = room.walkmesh;
    if(!wok?.edges) return;
    const o = room.offset ?? { x: 0, y: 0, z: 0 };
    for(const [edgeIndex, edge] of wok.edges){
      if(!room.doorways.has(doorwayKey(edge.vertIdx1, edge.vertIdx2))) continue;
      const s = edge.line.start, e = edge.line.end;
      const doorway: DoorwayEdge = {
        room: index,
        edgeIndex,
        start: { x: s.x + o.x, y: s.y + o.y, z: s.z + o.z },
        end: { x: e.x + o.x, y: e.y + o.y, z: e.z + o.z },
        joins: -1,
      };
      byRoom[index].push(doorway);
      const b = bounds[index];
      b.minX = Math.min(b.minX, doorway.start.x, doorway.end.x);
      b.maxX = Math.max(b.maxX, doorway.start.x, doorway.end.x);
      b.minY = Math.min(b.minY, doorway.start.y, doorway.end.y);
      b.maxY = Math.max(b.maxY, doorway.start.y, doorway.end.y);
    }
  });
  const near = (i: number, j: number) => {
    const a = bounds[i], b = bounds[j];
    return a.minX - tolerance <= b.maxX && b.minX - tolerance <= a.maxX && a.minY - tolerance <= b.maxY && b.minY - tolerance <= a.maxY;
  };
  for(let i = 0; i < rooms.length; i++){
    for(const doorway of byRoom[i]){
      for(let j = 0; j < rooms.length; j++){
        if(j === i || !byRoom[j].length || !near(i, j)) continue;
        if(liesAlong(doorway, byRoom[j], tolerance)){
          doorway.joins = j;
          break;
        }
      }
    }
  }
  const changes = rooms.map((room, index) => {
    const out = new Map<number, number>();
    const wok = room.walkmesh;
    if(!wok?.edges) return out;
    const joins = new Map(byRoom[index].map((d) => [d.edgeIndex, d.joins]));
    for(const [edgeIndex, edge] of wok.edges){
      const want = joins.get(edgeIndex) ?? -1;
      if(edge.transition !== want) out.set(edgeIndex, want);
    }
    return out;
  });
  return { doorways: byRoom.flat(), changes };
}
