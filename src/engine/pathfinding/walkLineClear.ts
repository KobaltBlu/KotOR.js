import { Box3, Triangle, Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { AreaRoom } from "@engine/module/area/AreaRoom";
import { getCreaturePersonalSpace, getPathPersonalSpace } from "@engine/combat/attackRange";
import { Utility } from "@core/utility/Utility";
import { isCreatureCapsuleClear } from "@engine/pathfinding/creatureCapsuleClear";
import { clippedLineSegmentWalkable } from "@engine/pathfinding/clippedLineSegment";
import { isStaticWalkClearDetailed } from "@engine/pathfinding/staticWalkBlockers";
import type { WalkmeshEdge } from "@engine/odyssey/WalkmeshEdge";
import {
  createWalkHitInfo,
  type WalkHitInfo,
} from "@engine/pathfinding/walkHitInfo";

/**
 * Walkability / creature clearance along a straight segment.
 *
 * Face-walk clipped line, detailed non-walk (doors/static/mesh), adaptive
 * samples, personal-space ring, height continuity, creature capsules,
 * walk-transition rooms, and wall edges.
 *
 * Use for direct-line plot, smooth string-pull, and drive/hop validation.
 * Do NOT call from PTH GenerateSuccessors / origin fan-out — those use
 * thin clearance in pthEdgeClear.ts (creatures + static door/placeable bits).
 */

/** Result codes used by party follow and other callers. */
export enum WalkLineHitCode {
  Fail = 0,
  Ok = 1,
  NonWalk = -1,
  DetailedBlock = -2,
  Creature = -3,
}

export type WalkLineHit = {
  ok: boolean;
  code: WalkLineHitCode;
  /** Farthest clear point along the segment (origin if none). */
  clearPoint: Vector3;
  /** Fraction 0..1 of the full segment that is clear. */
  clearT: number;
  /** Blocking creature id when a creature blocks the line. */
  blockingCreatureId?: number;
  /** Blocking door/placeable id when DetailedBlock. */
  blockingObjectId?: number;
  /** Optional walk-hit payload. */
  walkHit?: WalkHitInfo;
};

const _sample = new Vector3();
const _lateral = new Vector3();
const _heightProbe = new Vector3();
const _lineBox = new Box3();
const _ledgeProbe = new Vector3();
const _linePad = new Vector3();
const _lineBand = [new Vector3(), new Vector3()];
const _candidateFaces: any[] = [];
const _candidateEdges: WalkmeshEdge[] = [];
const _candidateRooms: AreaRoom[] = [];
/**
 * Last face isCandidatePointWalkable matched, valid only for the candidate
 * list it came from. hasWalkLineClear clears it whenever that list is refilled.
 */
let _walkFaceHint: { pointInFace2d?: (point: Vector3) => boolean } | undefined;
let _walkFaceHintList: unknown;

/**
 * Sample walkmesh Z at a 2D point (first matching walk face).
 * Returns NaN if no face.
 */
export function getWalkHeightAt(
  area: Area | undefined,
  point: Vector3,
  candidateFaces?: Array<{ pointInFace2d?: (point: Vector3) => boolean; triangle?: Triangle }>
): number {
  const faces = candidateFaces ?? area?.walkFaces;
  if(!faces?.length) return NaN;
  for(let i = 0, len = faces.length; i < len; i++){
    const f = faces[i];
    if(f.pointInFace2d(point)){
      f.triangle.closestPointToPoint(point, _heightProbe);
      return _heightProbe.z;
    }
  }
  return NaN;
}

/**
 * True when a point lies on a walkable face (candidate list or area walkmesh).
 */
function isCandidatePointWalkable(
  area: Area,
  point: Vector3,
  candidateFaces?: Array<{ pointInFace2d?: (point: Vector3) => boolean }>
): boolean {
  // Empty array must fall through — getWalkCandidatesForBox can return [] when
  // VIS cull missed a walkable strip; treating [] as filtered yields NonWalk.
  if(candidateFaces?.length){
    // Successive samples along one line usually land on the same face.
    if(_walkFaceHintList === candidateFaces && _walkFaceHint?.pointInFace2d?.(point)){
      return true;
    }
    for(let i = 0, len = candidateFaces.length; i < len; i++){
      const f = candidateFaces[i];
      if(f?.pointInFace2d?.(point)){
        _walkFaceHint = f;
        _walkFaceHintList = candidateFaces;
        return true;
      }
    }
    return false;
  }
  return typeof area.isPointWalkable === "function" ? area.isPointWalkable(point) : true;
}

/**
 * True if segment crosses a non-transition walk edge (wall).
 * Same rule as PathPoint.hasLOS / clipped-line exit when adjacent room is none.
 */
export function segmentCrossesBlockingWalkEdge(
  area: Area | undefined,
  a: Vector3,
  b: Vector3,
  candidateEdges?: WalkmeshEdge[]
): boolean {
  const edges = candidateEdges ?? area?.walkEdges;
  if(!edges?.length) return false;
  for(let j = 0, len = edges.length; j < len; j++){
    const edge = edges[j];
    if(!edge || edge.transition != -1) continue;
    if(Utility.LineLineIntersection(
      a.x, a.y, b.x, b.y,
      edge.line.start.x, edge.line.start.y,
      edge.line.end.x, edge.line.end.y
    )){
      return true;
    }
  }
  return false;
}

/** 2D distance from point (px, py) to segment a→b. */
function pointSegDist2d(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 1e-12 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/** Ledge test per edge: walk edges do not move, so the answer is kept. */
const _edgeIsLedge = new WeakMap<WalkmeshEdge, boolean>();

/**
 * True when there is walkable ground just behind a wall edge too: a ledge
 * between two floors rather than a wall with non-walk ground behind it.
 */
function isLedgeEdge(area: Area, edge: WalkmeshEdge): boolean {
  let ledge = _edgeIsLedge.get(edge);
  if(ledge !== undefined) return ledge;
  const s = edge.line.start;
  const e = edge.line.end;
  const n = edge.normal;
  const nLen = Math.hypot(n?.x ?? 0, n?.y ?? 0);
  ledge = false;
  if(nLen > 1e-6 && typeof area.isPointWalkable === "function"){
    _ledgeProbe.set(
      (s.x + e.x) * 0.5 - (n.x / nLen) * 0.05,
      (s.y + e.y) * 0.5 - (n.y / nLen) * 0.05,
      (s.z + e.z) * 0.5
    );
    ledge = !!area.isPointWalkable(_ledgeProbe);
  }
  _edgeIsLedge.set(edge, ledge);
  return ledge;
}

/**
 * True when segment a→b goes round the end of a ledge edge from one side of
 * it to the other within `clearance` of it (crossings of the edge itself are
 * tested separately). Passing alongside on one side is left to the mover's
 * own collision, which slides along. Edges that `origin` or `dest` already
 * sit within `clearance` of are skipped: a line that has to start or end
 * there cannot keep its distance from them.
 */
function segmentNearsLedgeEdge(
  area: Area,
  a: Vector3,
  b: Vector3,
  origin: Vector3,
  dest: Vector3,
  clearance: number,
  candidateEdges: WalkmeshEdge[] | undefined
): boolean {
  if(!candidateEdges?.length || !(clearance > 0)) return false;
  for(let j = 0, len = candidateEdges.length; j < len; j++){
    const edge = candidateEdges[j];
    if(!edge || edge.transition != -1) continue;
    const s = edge.line.start;
    const e = edge.line.end;
    const d = Math.min(
      pointSegDist2d(s.x, s.y, a.x, a.y, b.x, b.y),
      pointSegDist2d(e.x, e.y, a.x, a.y, b.x, b.y),
      pointSegDist2d(a.x, a.y, s.x, s.y, e.x, e.y),
      pointSegDist2d(b.x, b.y, s.x, s.y, e.x, e.y),
    );
    if(d >= clearance) continue;
    const ex = e.x - s.x;
    const ey = e.y - s.y;
    const sideA = ex * (a.y - s.y) - ey * (a.x - s.x);
    const sideB = ex * (b.y - s.y) - ey * (b.x - s.x);
    if(sideA * sideB > 0) continue;
    if(pointSegDist2d(origin.x, origin.y, s.x, s.y, e.x, e.y) < clearance) continue;
    if(pointSegDist2d(dest.x, dest.y, s.x, s.y, e.x, e.y) < clearance) continue;
    if(!isLedgeEdge(area, edge)) continue;
    return true;
  }
  return false;
}

/**
 * Room containing a point via walkable faces only.
 * No AABB fallback — overlapping room boxes caused false VIS/room fails.
 * Undefined → skip room connectivity.
 */
export function getRoomAtPoint(
  area: Area | undefined,
  point: Vector3,
  candidateFaces?: any[]
): AreaRoom | undefined {
  if(candidateFaces?.length){
    for(let i = 0, len = candidateFaces.length; i < len; i++){
      const face = candidateFaces[i];
      if(face?.pointInFace2d?.(point)){
        const room = face.walkmesh?.gameObject as AreaRoom | undefined;
        if(room) return room;
      }
    }
  }

  const rooms = area?.rooms;
  if(!rooms?.length) return undefined;

  for(let i = 0, len = rooms.length; i < len; i++){
    const room = rooms[i];
    const faces = room.collisionManager?.walkmesh?.walkableFaces;
    if(!faces?.length) continue;
    for(let f = 0, fl = faces.length; f < fl; f++){
      if(faces[f].pointInFace2d?.(point)){
        return room;
      }
    }
  }
  return undefined;
}

/** Cache: walkmesh transition adjacency (not VIS visibility links). */
const _walkAdjCache = new WeakMap<Area, { roomCount: number; adj: Map<string, Set<string>> }>();

/**
 * Undirected room graph from WalkmeshEdge.transition → area.rooms[index].
 * Direct-line uses walkmesh adjacency on clip exit, not VIS links.
 */
function getWalkRoomAdjacency(area: Area): Map<string, Set<string>> {
  const cached = _walkAdjCache.get(area);
  if(cached && cached.roomCount === area.rooms.length){
    return cached.adj;
  }

  const rooms = area.rooms;
  const adj = new Map<string, Set<string>>();
  const ensure = (name: string) => {
    let set = adj.get(name);
    if(!set){
      set = new Set<string>();
      adj.set(name, set);
    }
    return set;
  };

  for(let i = 0, len = rooms.length; i < len; i++){
    const room = rooms[i];
    if(!room?.roomName) continue;
    ensure(room.roomName);
    const edges = room.collisionManager?.walkmesh?.edges;
    if(!edges) continue;
    for(const edge of edges.values()){
      const t = edge.transition;
      if(typeof t !== 'number' || t < 0 || t >= len) continue;
      const other = rooms[t];
      if(!other?.roomName || other === room) continue;
      ensure(room.roomName).add(other.roomName);
      ensure(other.roomName).add(room.roomName);
    }
  }

  _walkAdjCache.set(area, { roomCount: rooms.length, adj });
  return adj;
}

/** BFS on walkmesh-transition room graph (endpoint coarse check; depth-capped). */
const ROOM_BFS_MAX_DEPTH = 16;

function roomsAreWalkConnected(
  area: Area,
  start: AreaRoom,
  dest: AreaRoom
): boolean {
  if(start === dest || start.roomName === dest.roomName) return true;
  const adj = getWalkRoomAdjacency(area);
  const startLinks = adj.get(start.roomName);
  const destLinks = adj.get(dest.roomName);
  // No transition data → cannot prove disconnect; allow (avoid false fails)
  if(!startLinks?.size && !destLinks?.size) return true;

  // Walkmesh-adjacent rooms along the clip (hop = transitions).
  // Cap BFS depth so distant graph paths are not treated as LOS-clear.
  type Node = { name: string; depth: number };
  const open: Node[] = [{ name: start.roomName, depth: 0 }];
  const seen = new Set<string>([start.roomName]);
  while(open.length){
    const cur = open.pop()!;
    if(cur.depth >= ROOM_BFS_MAX_DEPTH) continue;
    const links = adj.get(cur.name);
    if(!links) continue;
    for(const next of links){
      if(seen.has(next)) continue;
      if(next === dest.roomName) return true;
      seen.add(next);
      open.push({ name: next, depth: cur.depth + 1 });
    }
  }
  return false;
}

/** True if `next` is the same room or a 1-hop walkmesh neighbor of `cur`. */
function roomsAreAdjacentOrSame(
  area: Area,
  cur: AreaRoom,
  next: AreaRoom
): boolean {
  if(cur === next || cur.roomName === next.roomName) return true;
  const adj = getWalkRoomAdjacency(area);
  const links = adj.get(cur.roomName);
  if(!links?.size) return true; // no data → allow
  return links.has(next.roomName);
}

function adaptiveSteps(origin: Vector3, dest: Vector3, requested?: number): number {
  if(requested != null) return Math.max(4, requested);
  const dist = Math.hypot(dest.x - origin.x, dest.y - origin.y);
  // ~1 sample / 0.4m, clamp 8..48 (continuous clip)
  return Math.max(8, Math.min(48, Math.ceil(dist / 0.4) + 1));
}

/**
 * Test whether origin→dest is walkable (and optionally creature-clear).
 * @param checkCreatures When true, treat creature spheres as blockers.
 * @param maxHeightDelta Max |ΔZ| between consecutive walk samples (height cylinder).
 */
export function hasWalkLineClear(
  area: Area | undefined,
  origin: Vector3,
  dest: Vector3,
  options: {
    owner?: GameObject;
    personalSpace?: number;
    checkCreatures?: boolean;
    /** Creature ids to skip in the creature capsule test. */
    ignoreCreatureIds?: number[];
    /** Treat party members as non-blocking (creature hit + party member). */
    allowPartyCreatures?: boolean;
    maxHeightDelta?: number;
    steps?: number;
    /** Skip room-adjacency / connectivity (grid neighbor micro-steps). */
    skipRoomCheck?: boolean;
    /** Skip face-walk clipped-line check (micro-steps / grid). */
    skipClippedLine?: boolean;
    /** Collect walk-hit info on creature / mesh blocks. */
    collectHitInfo?: boolean;
    /**
     * Soft-clear door/placeable start overlap (PlayerControl escape).
     * Pathfinding / AI leave this false.
     */
    softClearStartOverlap?: boolean;
    /**
     * Keep the line a personal space clear of ledge ends it cuts round.
     * Path shaping asks for this; a mover checking whether the hop in front
     * of it is still walkable does not, since the ledge does not stop it.
     */
    ledgeClearance?: boolean;
    /** Only `ok` and `code` matter to the caller: don't look for how far a blocked line gets. */
    onlyWhetherClear?: boolean;
  } = {}
): WalkLineHit {
  const clearPoint = origin.clone();
  if(!area){
    return { ok: false, code: WalkLineHitCode.Fail, clearPoint, clearT: 0 };
  }

  const steps = adaptiveSteps(origin, dest, options.steps);
  const perspace = options.personalSpace
    ?? (options.owner ? getPathPersonalSpace(options.owner as Creature) : 0.5);
  const checkCreatures = options.checkCreatures !== false;
  const ignore = options.ignoreCreatureIds;
  const allowParty = options.allowPartyCreatures === true;
  const maxDz = options.maxHeightDelta ?? 2.5;
  const checkRooms = options.skipRoomCheck !== true && !!area.rooms?.length;
  const checkClip = options.skipClippedLine !== true;
  const walkHit = options.collectHitInfo ? createWalkHitInfo() : undefined;
  const candidateSource = (area as any).getWalkCandidatesForBox;
  _walkFaceHint = undefined;
  _walkFaceHintList = undefined;
  const [bandLow, bandHigh] = _lineBand;
  bandLow.copy(origin);
  bandHigh.copy(dest);
  if(bandLow.z > bandHigh.z){
    bandLow.z = dest.z;
    bandHigh.z = origin.z;
  }

  // Clipped line per room before non-walk / creature tests
  let tracedOnMesh = false;
  if(checkClip && area.walkFaces?.length){
    const clip = clippedLineSegmentWalkable(area, origin, dest);
    if(!clip.ok){
      clearPoint.copy(clip.clearPoint);
      return {
        ok: false,
        code: WalkLineHitCode.NonWalk,
        clearPoint,
        clearT: clip.clearT,
      };
    }
    tracedOnMesh = clip.traced === true && clip.clearT >= 1;
    // The ground may rise or fall any distance along the way.
    if(clip.minZ < bandLow.z) bandLow.z = clip.minZ;
    if(clip.maxZ > bandHigh.z) bandHigh.z = clip.maxZ;
  }

  // The walk tests are 2D, but the face query box is 3D: path points carry
  // their graph node's height, which can sit a little off the walk surface
  // (sloped hulls), so the box spans the line's own height band and what one step allows.
  const pad = Math.max(0.1, perspace + 0.1);
  const candidates = typeof candidateSource === "function"
    ? candidateSource.call(
      area,
      _lineBox.setFromPoints(_lineBand).expandByVector(_linePad.set(pad, pad, Math.max(pad, maxDz))),
      { faces: _candidateFaces, edges: _candidateEdges, rooms: _candidateRooms }
    )
    : undefined;
  const candidateFaces = candidates?.faces as any[] | undefined;
  const candidateEdges = candidates?.edges as WalkmeshEdge[] | undefined;

  // Detailed non-walk (doors/static/mesh) after clip → DetailedBlock.
  // Full-segment block still reports farthest clear fraction for partial paths.
  if(checkClip){
    const polys = isStaticWalkClearDetailed(area, origin, dest, {
      personalSpace: perspace,
      hit: walkHit,
      skipMesh: options.skipClippedLine === true,
      softClearStartOverlap: options.softClearStartOverlap === true,
      candidateFaces,
    });
    if(!polys.clear){
      const clearT = options.onlyWhetherClear ? 0 : refineDetailedClearT(
        area,
        origin,
        dest,
        perspace,
        options.skipClippedLine === true,
        clearPoint,
        options.softClearStartOverlap === true,
        polys.blockingObjectId
      );
      return {
        ok: false,
        code: WalkLineHitCode.DetailedBlock,
        clearPoint,
        clearT,
        blockingObjectId: polys.blockingObjectId,
        walkHit,
      };
    }
  }

  // A line followed over the walkmesh from face to face needs none of the
  // guesses below about rooms, steps in height or ground to either side.
  let startRoom: AreaRoom | undefined;
  if(checkRooms && !tracedOnMesh){
    startRoom = getRoomAtPoint(area, origin, candidateFaces);
    const endRoom = getRoomAtPoint(area, dest, candidateFaces);
    // Only fail when both endpoints map to walk faces AND walk-transition
    // graph proves disconnect (VIS linkedRooms are wrong for this).
    if(startRoom && endRoom && !roomsAreWalkConnected(area, startRoom, endRoom)){
      return { ok: false, code: WalkLineHitCode.Fail, clearPoint, clearT: 0 };
    }
  }

  let clearT = 0;
  // Along a followed line the heights only serve the clear point.
  const needsHeights = !tracedOnMesh || !options.onlyWhetherClear;
  let prevZ = needsHeights ? getWalkHeightAt(area, origin, candidateFaces) : NaN;
  if(isNaN(prevZ)) prevZ = origin.z;
  const prevSample = origin.clone();
  // Track current room along the clip — 1-hop adjacency only
  let walkRoom = startRoom;

  for(let i = 1; i <= steps; i++){
    const t = i / steps;
    _sample.set(
      origin.x + (dest.x - origin.x) * t,
      origin.y + (dest.y - origin.y) * t,
      origin.z + (dest.z - origin.z) * t
    );

    // Non-transition walk edge = wall
    if(segmentCrossesBlockingWalkEdge(area, prevSample, _sample, candidateEdges)){
      if(!options.onlyWhetherClear) refineClearPoint(area, origin, dest, clearT, t, clearPoint, perspace);
      return {
        ok: false,
        code: WalkLineHitCode.NonWalk,
        clearPoint,
        clearT,
      };
    }

    if(!isCandidatePointWalkable(area, _sample, candidateFaces)){
      if(!options.onlyWhetherClear) refineClearPoint(area, origin, dest, clearT, t, clearPoint, perspace);
      return {
        ok: false,
        code: WalkLineHitCode.NonWalk,
        clearPoint,
        clearT,
      };
    }

    // A ledge between two walkable floors has walkable ground on both sides,
    // so the side probes below never see it: a line may not cut round its end
    // from one side to the other closer than the mover's personal space, the
    // room its own collision needs. Otherwise the mover presses against the
    // ledge's end short of the waypoint beyond it.
    if(options.ledgeClearance && perspace > 0.05 && segmentNearsLedgeEdge(area, prevSample, _sample, origin, dest, perspace, candidateEdges)){
      if(!options.onlyWhetherClear) refineClearPoint(area, origin, dest, clearT, t, clearPoint, perspace);
      return {
        ok: false,
        code: WalkLineHitCode.NonWalk,
        clearPoint,
        clearT,
      };
    }

    if(checkRooms && walkRoom){
      const sampleRoom = getRoomAtPoint(area, _sample, candidateFaces);
      if(sampleRoom && !roomsAreAdjacentOrSame(area, walkRoom, sampleRoom)){
        if(!options.onlyWhetherClear) refineClearPoint(area, origin, dest, clearT, t, clearPoint, perspace);
        return {
          ok: false,
          code: WalkLineHitCode.Fail,
          clearPoint,
          clearT,
        };
      }
      if(sampleRoom) walkRoom = sampleRoom;
    }

    const z = needsHeights ? getWalkHeightAt(area, _sample, candidateFaces) : NaN;
    if(!isNaN(z)){
      if(!tracedOnMesh && Math.abs(z - prevZ) > maxDz){
        if(!options.onlyWhetherClear) refineClearPoint(area, origin, dest, clearT, t, clearPoint, perspace);
        return {
          ok: false,
          code: WalkLineHitCode.DetailedBlock,
          clearPoint,
          clearT,
        };
      }
      prevZ = z;
      _sample.z = z;
    }

    if(!tracedOnMesh && perspace > 0.05){
      let ringBlocked = false;
      for(let a = 0; a < 4; a++){
        const ang = (a * Math.PI) / 2;
        _lateral.set(
          _sample.x + Math.cos(ang) * perspace * 0.5,
          _sample.y + Math.sin(ang) * perspace * 0.5,
          _sample.z
        );
        if(!isCandidatePointWalkable(area, _lateral, candidateFaces)){
          ringBlocked = true;
          break;
        }
      }
      if(ringBlocked){
        if(!options.onlyWhetherClear) refineClearPoint(area, origin, dest, clearT, t, clearPoint, perspace);
        return {
          ok: false,
          code: WalkLineHitCode.NonWalk,
          clearPoint,
          clearT,
        };
      }
    }

    clearPoint.copy(_sample);
    clearT = t;
    prevSample.copy(_sample);
  }

  // Creature personal-space capsules on the (clipped) segment
  if(checkCreatures){
    const creSpace = options.owner
      ? getCreaturePersonalSpace(options.owner as Creature)
      : perspace;
    const creatures = isCreatureCapsuleClear(area, origin, dest, {
      owner: options.owner,
      crePersonalSpace: creSpace,
      ignoreCreatureIds: ignore,
      allowPartyCreatures: allowParty,
      hit: walkHit,
    });
    if(!creatures.clear){
      return {
        ok: false,
        code: WalkLineHitCode.Creature,
        clearPoint,
        clearT: Math.max(0, clearT - 0.05),
        blockingCreatureId: creatures.blockingCreatureId,
        walkHit,
      };
    }
  }

  return {
    ok: clearT >= 0.999,
    code: clearT >= 0.999 ? WalkLineHitCode.Ok : WalkLineHitCode.Fail,
    clearPoint,
    clearT,
    walkHit,
  };
}

/**
 * Binary-search farthest t where origin→lerp(t) clears detailed non-walk.
 * Partial-path recovery needs clearT > 0 when a static object only blocks
 * near the destination (e.g. console placeable beside a waypoint).
 *
 * When `blockingObjectId` is known, each mid sample tests only that object
 * (or room mesh when id is missing) instead of a full area scan.
 */
function refineDetailedClearT(
  area: Area,
  origin: Vector3,
  dest: Vector3,
  perspace: number,
  skipMesh: boolean,
  out: Vector3,
  softClearStartOverlap = false,
  blockingObjectId?: number,
  forceFull = false
): number {
  const scoped = !forceFull && blockingObjectId != null;
  const meshOnly = !forceFull && !scoped && !skipMesh;
  let lo = 0;
  let hi = 1;
  out.copy(origin);
  for(let k = 0; k < 10; k++){
    const mid = (lo + hi) * 0.5;
    _sample.set(
      origin.x + (dest.x - origin.x) * mid,
      origin.y + (dest.y - origin.y) * mid,
      origin.z + (dest.z - origin.z) * mid
    );
    const midPolys = isStaticWalkClearDetailed(area, origin, _sample, {
      personalSpace: perspace,
      skipMesh: scoped ? true : skipMesh,
      softClearStartOverlap,
      onlyObjectId: scoped ? blockingObjectId : undefined,
      meshOnly: meshOnly,
    });
    if(midPolys.clear){
      lo = mid;
      out.copy(_sample);
      const z = getWalkHeightAt(area, _sample);
      if(!isNaN(z)) out.z = z;
    }else{
      hi = mid;
    }
  }

  // Scoped refine can miss a second blocker closer to origin — verify and
  // fall back to a full (unscoped) binary search when needed.
  if(!forceFull && (scoped || meshOnly)){
    const verify = isStaticWalkClearDetailed(area, origin, out, {
      personalSpace: perspace,
      skipMesh,
      softClearStartOverlap,
    });
    if(!verify.clear){
      return refineDetailedClearT(
        area,
        origin,
        dest,
        perspace,
        skipMesh,
        out,
        softClearStartOverlap,
        undefined,
        true
      );
    }
  }
  return lo;
}

/** Binary search last walkable t in (lo, hi). */
function refineClearPoint(
  area: Area,
  origin: Vector3,
  dest: Vector3,
  lo: number,
  hi: number,
  out: Vector3,
  _perspace: number
){
  let best = lo;
  for(let k = 0; k < 6; k++){
    const mid = (best + hi) * 0.5;
    _sample.set(
      origin.x + (dest.x - origin.x) * mid,
      origin.y + (dest.y - origin.y) * mid,
      origin.z + (dest.z - origin.z) * mid
    );
    if(area.isPointWalkable(_sample)){
      best = mid;
      out.copy(_sample);
      const z = getWalkHeightAt(area, _sample);
      if(!isNaN(z)) out.z = z;
    }else{
      hi = mid;
    }
  }
}

/**
 * Binary expand toward dest from origin for farthest walkable point
 * (partial-path recovery when the full line fails).
 */
export function farthestClearPoint(
  area: Area | undefined,
  origin: Vector3,
  dest: Vector3,
  options: {
    owner?: GameObject;
    personalSpace?: number;
    checkCreatures?: boolean;
  } = {}
): Vector3 {
  const hit = hasWalkLineClear(area, origin, dest, { ...options, steps: 24 });
  if(hit.ok) return dest.clone();
  if(hit.clearT < 0.05) return origin.clone();
  return hit.clearPoint.clone();
}

/**
 * True when origin→dest has a fully clear direct line.
 */
export function hasClearWalkLine(
  area: Area | undefined,
  origin: Vector3,
  dest: Vector3,
  owner?: GameObject
): boolean {
  if(!area) return false;
  // The line is clear only if it is both walkable and creature-clear. The
  // creature test is far cheaper than the walk samples and fails most often
  // during smoothing and grid snaps, so run it first.
  const creSpace = owner
    ? getCreaturePersonalSpace(owner as Creature)
    : 0.5;
  if(!isCreatureCapsuleClear(area, origin, dest, { owner, crePersonalSpace: creSpace }).clear){
    return false;
  }
  return hasWalkLineClear(area, origin, dest, {
    owner,
    checkCreatures: false,
    ledgeClearance: true,
    onlyWhetherClear: true,
  }).ok;
}
