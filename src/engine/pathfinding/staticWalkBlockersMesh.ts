import { Box3, Matrix4, Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import type { OdysseyFace3 } from "@engine/render/odyssey";
import type { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import {
  WalkHitKind,
  type WalkHitInfo,
} from "@engine/pathfinding/walkHitInfo";
import { isWalkCheckBlockingFace } from "@engine/pathfinding/walkCheckMaterialMask";

/**
 * Walkmesh faces standing in the way of a move: a corridor one personal space
 * to either side, flat at the start and round at the destination.
 *
 * @file staticWalkBlockersMesh.ts
 */

export type StaticWalkBlockersMeshResult = {
  clear: boolean;
};

const _sample = new Vector3();
const _queryBox = new Box3();
const _queryMin = new Vector3();
const _queryMax = new Vector3();
const _faceScratch: OdysseyFace3[] = [];

function isBlockingFace(face: OdysseyFace3 | undefined): boolean {
  return isWalkCheckBlockingFace(face);
}

function meshFaces(wok: OdysseyWalkMesh | undefined): OdysseyFace3[] | undefined {
  if(!wok) return undefined;
  return wok.faces?.length ? wok.faces : undefined;
}


/**
 * True when segment a→b comes within `radius` of (cx, cy) — including edges
 * that lie entirely inside the circle (which boundary-crossing tests miss).
 */
export function circleTouchesSegment2d(
  cx: number,
  cy: number,
  radius: number,
  ax: number, ay: number,
  bx: number, by: number
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if(lenSq > 1e-12){
    t = ((cx - ax) * dx + (cy - ay) * dy) / lenSq;
    if(t < 0) t = 0;
    else if(t > 1) t = 1;
  }
  const px = ax + dx * t - cx;
  const py = ay + dy * t - cy;
  return px * px + py * py < radius * radius;
}

/**
 * Approximate collision mesh IntersectCircle2d
 * circle-segment intersections in 2D (return count 0/1/2).
 */
export function intersectCircle2d(
  centerX: number,
  centerY: number,
  radius: number,
  ax: number, ay: number,
  bx: number, by: number,
  out1?: { x: number; y: number },
  out2?: { x: number; y: number }
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const fx = ax - centerX;
  const fy = ay - centerY;
  const a = dx * dx + dy * dy;
  if(a < 1e-12){
    const d = Math.hypot(fx, fy);
    if(Math.abs(d - radius) < 1e-4){
      if(out1){ out1.x = ax; out1.y = ay; }
      return 1;
    }
    return 0;
  }
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - 4 * a * c;
  if(disc < 0) return 0;
  if(disc === 0){
    const t = -b / (2 * a);
    if(t >= 0 && t <= 1){
      if(out1){ out1.x = ax + dx * t; out1.y = ay + dy * t; }
      return 1;
    }
    return 0;
  }
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);
  let n = 0;
  if(t1 >= 0 && t1 <= 1){
    if(out1){ out1.x = ax + dx * t1; out1.y = ay + dy * t1; }
    n++;
  }
  if(t2 >= 0 && t2 <= 1){
    const o = n === 0 ? out1 : out2;
    if(o){ o.x = ax + dx * t2; o.y = ay + dy * t2; }
    n++;
  }
  return n;
}

/**
 * True when segment va→vb enters the corridor swept from (ax, ay) over `len`
 * along (dirX, dirY): flat at the start, `radius` to either side.
 */
function segmentEntersCorridor(
  ax: number, ay: number,
  dirX: number, dirY: number, len: number,
  radius: number,
  va: Vector3, vb: Vector3
): boolean {
  const along = (va.x - ax) * dirX + (va.y - ay) * dirY;
  const side = (va.y - ay) * dirX - (va.x - ax) * dirY;
  const dAlong = (vb.x - va.x) * dirX + (vb.y - va.y) * dirY;
  const dSide = (vb.y - va.y) * dirX - (vb.x - va.x) * dirY;
  let enter = 0;
  let leave = 1;
  const within = (start: number, delta: number, low: number, high: number): boolean => {
    if(Math.abs(delta) < 1e-9) return start > low && start < high;
    const t0 = (low - start) / delta;
    const t1 = (high - start) / delta;
    enter = Math.max(enter, Math.min(t0, t1));
    leave = Math.min(leave, Math.max(t0, t1));
    return enter < leave;
  };
  return within(along, dAlong, 0, len) && within(side, dSide, -radius, radius);
}

/** Room left between a mover and the edge it stops at. */
const EDGE_STANDOFF = 0.03;

/**
 * How far a mover `radius` wide gets along the move before it meets edge
 * va→vb, or the end of it when it passes the edge itself by.
 */
function contactDistance(
  ax: number, ay: number,
  dirX: number, dirY: number, len: number,
  radius: number,
  va: Vector3, vb: Vector3
): number {
  const ex = vb.x - va.x;
  const ey = vb.y - va.y;
  const edgeLen = Math.hypot(ex, ey);
  let distance = 0;
  if(edgeLen > 1e-8){
    let nx = -ey / edgeLen;
    let ny = ex / edgeLen;
    let gap = (ax - va.x) * nx + (ay - va.y) * ny;
    if(gap < 0){
      nx = -nx; ny = -ny; gap = -gap;
    }
    const closing = -(dirX * nx + dirY * ny);
    // Moving along the edge: no way forward at all.
    if(closing < 1e-6) return 0;
    distance = (gap - radius) / closing;
    const t = (
      (ax + dirX * distance - va.x) * ex + (ay + dirY * distance - va.y) * ey
    ) / (edgeLen * edgeLen);
    if(t >= 0 && t <= 1) return Math.max(0, Math.min(len, distance - EDGE_STANDOFF));
    const end = t < 0 ? va : vb;
    distance = (end.x - ax) * dirX + (end.y - ay) * dirY + 0.001 - radius;
  }
  return Math.max(0, Math.min(len, distance));
}

/**
 * Approximate IntersectLineSegments2d — true if segments cross in 2D.
 */
export function intersectLineSegments2d(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number
): boolean {
  const abx = bx - ax, aby = by - ay;
  const cdx = dx - cx, cdy = dy - cy;
  const det = abx * cdy - cdx * aby;
  if(Math.abs(det) < 1e-12) return false;
  const acx = cx - ax, acy = cy - ay;
  const t = (acx * cdy - cdx * acy) / det;
  const u = (acx * aby - abx * acy) / det;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

function faceVerts(face: OdysseyFace3): [Vector3, Vector3, Vector3] | undefined {
  const wm = face.walkmesh;
  if(!wm?.vertices) return undefined;
  const a = wm.vertices[face.a];
  const b = wm.vertices[face.b];
  const c = wm.vertices[face.c];
  if(!a || !b || !c) return undefined;
  return [a, b, c];
}

/**
 * True when the start point lies on the face footprint (stuck inside).
 */
function startInteriorOnFace(
  face: OdysseyFace3,
  ax: number, ay: number, az: number
): boolean {
  _sample.set(ax, ay, az);
  return !!face.pointInFace2d?.(_sample);
}

/**
 * True when the start personal-space circle intersects any face edge.
 * Used with softClearStartOverlap so a capsule already wedged against a PWK
 * can leave via dest-only tests (the corridor test would otherwise never clear).
 * Uses a small graze pad so near-contacts (gap ≈ 2*r) still soft-clear.
 */
function startCircleTouchesFace(
  face: OdysseyFace3,
  ax: number,
  ay: number,
  radius: number
): boolean {
  const verts = faceVerts(face);
  if(!verts) return false;
  const edges: [Vector3, Vector3][] = [
    [verts[0], verts[1]], [verts[1], verts[2]], [verts[2], verts[0]],
  ];
  const touchR = radius + 0.05;
  for(let e = 0; e < 3; e++){
    const va = edges[e][0];
    const vb = edges[e][1];
    if(circleTouchesSegment2d(ax, ay, touchR, va.x, va.y, vb.x, vb.y)){
      return true;
    }
  }
  return false;
}

/**
 * True when a face normal is usable as a horizontal wall normal.
 * Near-Z / tiny-XY normals (flat Nonwalk skirts, desk PWK) must fall through
 * to 2D edge derivation for collide-and-slide.
 */
function faceNormalUsableAsWallXY(fn: Vector3 | undefined): boolean {
  if(!fn) return false;
  const xy = Math.hypot(fn.x, fn.y);
  if(xy < 1e-3) return false;
  if(Math.abs(fn.z) > 0.9) return false;
  return true;
}

/**
 * XY contact normal for Edge hits. Flat PWK / room Nonwalk faces often have
 * zero or near-Z face normals — PlayerControl slide needs an outward XY normal
 * or projectOntoTangent cancels all motion against −desired fallback.
 */
function fillEdgeHitNormal(
  hit: WalkHitInfo,
  face: OdysseyFace3,
  va: Vector3,
  vb: Vector3,
  refX: number,
  refY: number
): void {
  // Contact past either end of the edge is against its rounded end cap: the
  // normal points from that endpoint to the creature. The edge's own normal
  // there slides the creature along the edge line, straight back into the
  // cap, and it never gets round the corner.
  const sx = vb.x - va.x;
  const sy = vb.y - va.y;
  const segLenSq = sx * sx + sy * sy;
  if(segLenSq > 1e-12){
    const t = ((refX - va.x) * sx + (refY - va.y) * sy) / segLenSq;
    if(t < 0 || t > 1){
      const px = t < 0 ? va.x : vb.x;
      const py = t < 0 ? va.y : vb.y;
      const rx = refX - px;
      const ry = refY - py;
      const rl = Math.hypot(rx, ry);
      if(rl > 1e-6){
        hit.normal.set(rx / rl, ry / rl, 0);
        return;
      }
    }
  }
  const fn = face.normal;
  if(faceNormalUsableAsWallXY(fn)){
    hit.normal.copy(fn!);
    return;
  }
  let ex = vb.x - va.x;
  let ey = vb.y - va.y;
  const el = Math.hypot(ex, ey);
  if(el < 1e-8){
    hit.normal.set(0, 0, 1);
    return;
  }
  ex /= el;
  ey /= el;
  let nx = -ey;
  let ny = ex;
  const mx = (va.x + vb.x) * 0.5;
  const my = (va.y + vb.y) * 0.5;
  if((refX - mx) * nx + (refY - my) * ny < 0){
    nx = -nx;
    ny = -ny;
  }
  hit.normal.set(nx, ny, 0);
}

/** Dest-only face hit (escape when start already sits on a mesh footprint). */
function destOnlyHitsFace(
  face: OdysseyFace3,
  bx: number, by: number, bz: number,
  radius: number,
  hit?: WalkHitInfo
): boolean {
  const verts = faceVerts(face);
  if(!verts) return false;
  const edges: [Vector3, Vector3][] = [
    [verts[0], verts[1]], [verts[1], verts[2]], [verts[2], verts[0]],
  ];
  const destR = radius + 0.001;
  for(let e = 0; e < 3; e++){
    const va = edges[e][0];
    const vb = edges[e][1];
    if(circleTouchesSegment2d(bx, by, destR, va.x, va.y, vb.x, vb.y)){
      if(hit){
        hit.kind = WalkHitKind.Edge;
        hit.hitPoint.set(bx, by, bz);
        hit.edgeA = va.clone();
        hit.edgeB = vb.clone();
        fillEdgeHitNormal(hit, face, va, vb, bx, by);
      }
      return true;
    }
  }
  _sample.set(bx, by, bz);
  if(face.pointInFace2d?.(_sample)){
    if(hit){
      hit.kind = WalkHitKind.Interior;
      face.triangle?.closestPointToPoint?.(_sample, hit.hitPoint);
      if(face.normal) hit.normal.copy(face.normal);
      else hit.normal.set(0, 0, 1);
    }
    return true;
  }
  return false;
}

/** Distance along the move to the contact held in the caller's hit info. */
type NearestContact = { distance: number };

/**
 * True when a face stands in the corridor from→to. The corridor is flat at the
 * start, so something behind the mover does not stop it walking away, and
 * round at the destination. With `hit`, the contact is written there when it
 * comes before the one in `nearest`.
 */
function corridorHitsFace(
  face: OdysseyFace3,
  ax: number, ay: number, bx: number, by: number,
  az: number, bz: number,
  radius: number,
  hit: WalkHitInfo | undefined,
  nearest: NearestContact,
  softClearStartOverlap = false
): boolean {
  const verts = faceVerts(face);
  if(!verts) return false;
  const len = Math.hypot(bx - ax, by - ay);
  const dirX = (bx - ax) / len;
  const dirY = (by - ay) / len;
  let blocked = false;

  // An edge crossed on the way into the face comes before its inside.
  for(let e = 0; e < 3; e++){
    const va = verts[e];
    const vb = verts[(e + 1) % 3];
    if(
      !segmentEntersCorridor(ax, ay, dirX, dirY, len, radius, va, vb) &&
      !circleTouchesSegment2d(bx, by, radius + 0.001, va.x, va.y, vb.x, vb.y)
    ) continue;
    if(!hit) return true;
    blocked = true;
    const distance = contactDistance(ax, ay, dirX, dirY, len, radius, va, vb);
    if(distance >= nearest.distance) continue;
    nearest.distance = distance;
    hit.kind = WalkHitKind.Edge;
    hit.edgeA = va.clone();
    hit.edgeB = vb.clone();
    hit.hitPoint.set(ax + dirX * distance, ay + dirY * distance, az + (bz - az) * distance / len);
    fillEdgeHitNormal(hit, face, va, vb, hit.hitPoint.x, hit.hitPoint.y);
  }
  if(blocked) return true;

  const steps = 4;
  for(let i = softClearStartOverlap ? 1 : 0; i <= steps; i++){
    const t = i / steps;
    _sample.set(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t);
    if(!face.pointInFace2d(_sample)) continue;
    if(hit){
      nearest.distance = -1;
      hit.kind = WalkHitKind.Interior;
      face.triangle.closestPointToPoint(_sample, hit.hitPoint);
      if(face.normal) hit.normal.copy(face.normal);
      else hit.normal.set(0, 0, 1);
    }
    return true;
  }
  return false;
}

function faceOverlapsCorridorAabb(
  face: OdysseyFace3,
  minX: number, maxX: number,
  minY: number, maxY: number
): boolean {
  const verts = faceVerts(face);
  if(!verts) return true; // can't cull
  let fMinX = Infinity, fMaxX = -Infinity, fMinY = Infinity, fMaxY = -Infinity;
  for(let i = 0; i < 3; i++){
    const v = verts[i];
    fMinX = Math.min(fMinX, v.x);
    fMaxX = Math.max(fMaxX, v.x);
    fMinY = Math.min(fMinY, v.y);
    fMaxY = Math.max(fMaxY, v.y);
  }
  return !(fMaxX < minX || fMinX > maxX || fMaxY < minY || fMinY > maxY);
}

const _localFrom = new Vector3();
const _localTo = new Vector3();
const _invMatrix = new Matrix4();

/**
 * True when `from` is interior to or within personal-space of any blocking face
 * on this walkmesh (WorldToLocal aware). Used to force dest-only across all
 * placeables when wedged between multiple props.
 */
export function walkMeshHasStartOverlap(
  wok: OdysseyWalkMesh | undefined,
  from: Vector3,
  options: {
    personalSpace?: number;
    blockAllFaces?: boolean;
    faceStartIndex?: number;
  } = {}
): boolean {
  const faces = meshFaces(wok);
  if(!faces?.length) return false;

  let ax = from.x, ay = from.y, az = from.z;
  const mw = wok!.matrixWorld;
  if(mw){
    _invMatrix.copy(mw).invert();
    _localFrom.copy(from).applyMatrix4(_invMatrix);
    ax = _localFrom.x; ay = _localFrom.y; az = _localFrom.z;
  }

  const radius = Math.max(0.05, options.personalSpace ?? 0.5);
  const blockAll = !!options.blockAllFaces;
  const start = Math.max(0, options.faceStartIndex ?? 0);
  for(let i = start, len = faces.length; i < len; i++){
    const face = faces[i];
    if(!blockAll && !isBlockingFace(face)) continue;
    if(
      startInteriorOnFace(face, ax, ay, az) ||
      startCircleTouchesFace(face, ax, ay, radius)
    ){
      return true;
    }
  }
  return false;
}

/**
 * Test a single walkmesh (door / placeable surface) against the stadium corridor.
 * Applies WorldToLocal when `matrixWorld` is set — door DWK verts stay in
 * BWM local space; matrix is T(obj) * R * T(header.position).
 *
 * `faceStartIndex`: skip faces below walkable/adjacency count (collision mesh
 * non-walk face range). Doors with adjacency 0 still test all Nonwalk faces.
 *
 * `blockAllFaces`: every face blocks, whatever its material. Doors and
 * placeables work this way; only room meshes go by the walk-check material.
 */
export function isStaticWalkClearOnWalkMesh(
  wok: OdysseyWalkMesh | undefined,
  from: Vector3,
  to: Vector3,
  options: {
    personalSpace?: number;
    hit?: WalkHitInfo;
    blockAllFaces?: boolean;
    faceStartIndex?: number;
    /** Skip start-circle / enable interior escape (PlayerControl collide-and-slide). */
    softClearStartOverlap?: boolean;
    /**
     * Force dest-only tests even when this mesh does not touch the start
     * capsule. Used by area queries when any sibling placeable already overlaps
     * so corridor tests against neighbors cannot clearT=0 the escape.
     */
    forceDestOnly?: boolean;
  } = {}
): StaticWalkBlockersMeshResult {
  const faces = meshFaces(wok);
  if(!faces?.length) return { clear: true };
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  if(dist < 1e-8) return { clear: true };

  // WorldToLocal: query in mesh/object space when matrixWorld is present
  let ax = from.x, ay = from.y, az = from.z;
  let bx = to.x, by = to.y, bz = to.z;
  const mw = wok.matrixWorld;
  if(mw){
    _invMatrix.copy(mw).invert();
    _localFrom.copy(from).applyMatrix4(_invMatrix);
    _localTo.copy(to).applyMatrix4(_invMatrix);
    ax = _localFrom.x; ay = _localFrom.y; az = _localFrom.z;
    bx = _localTo.x; by = _localTo.y; bz = _localTo.z;
  }

  const perspace = options.personalSpace ?? 0.5;
  const radius = Math.max(0.05, perspace);
  const hit = options.hit;
  const expand = radius + 0.05;
  const minX = Math.min(ax, bx) - expand;
  const maxX = Math.max(ax, bx) + expand;
  const minY = Math.min(ay, by) - expand;
  const maxY = Math.max(ay, by) + expand;
  const blockAll = !!options.blockAllFaces;
  const start = Math.max(0, options.faceStartIndex ?? 0);
  const softStart = !!options.softClearStartOverlap;

  // Soft-start escape: if start is interior OR the capsule already touches a
  // blocking edge, only require dest clear. Otherwise the corridor test would keep
  // clearT=0 forever when wedged between placeables (gap < 2*radius).
  // forceDestOnly: sibling placeable already overlaps — treat this mesh the same.
  let startOverlapping = !!options.forceDestOnly;
  if(softStart && !startOverlapping){
    for(let i = start, len = faces.length; i < len; i++){
      const face = faces[i];
      if(!blockAll && !isBlockingFace(face)) continue;
      if(
        startInteriorOnFace(face, ax, ay, az) ||
        startCircleTouchesFace(face, ax, ay, radius)
      ){
        startOverlapping = true;
        break;
      }
    }
  }

  const nearest: NearestContact = { distance: Infinity };
  let clear = true;
  for(let i = start, len = faces.length; i < len; i++){
    const face = faces[i];
    if(!blockAll && !isBlockingFace(face)) continue;
    if(!faceOverlapsCorridorAabb(face, minX, maxX, minY, maxY)) continue;
    const blocked = startOverlapping
      ? destOnlyHitsFace(face, bx, by, bz, radius, hit)
      : corridorHitsFace(face, ax, ay, bx, by, az, bz, radius, hit, nearest, softStart);
    if(!blocked) continue;
    clear = false;
    // Only a contact report needs the rest: the nearest one counts.
    if(!hit || startOverlapping || nearest.distance < 0) break;
  }
  // Hit point / normal are in local space — map back to world for callers
  if(!clear && hit && mw){
    if(hit.hitPoint) hit.hitPoint.applyMatrix4(mw);
    hit.normal.transformDirection(mw);
    if(hit.edgeA) hit.edgeA.applyMatrix4(mw);
    if(hit.edgeB) hit.edgeB.applyMatrix4(mw);
  }
  return { clear };
}

/**
 * True when `from` is interior to or within personal-space of any blocking
 * walk-check face in `faces` (room Nonwalk skirts / area mesh).
 */
export function areaBlockingFacesHaveStartOverlap(
  faces: OdysseyFace3[] | undefined,
  from: Vector3,
  personalSpace = 0.5
): boolean {
  if(!faces?.length) return false;
  const radius = Math.max(0.05, personalSpace);
  for(let i = 0, len = faces.length; i < len; i++){
    const face = faces[i];
    if(!isBlockingFace(face)) continue;
    if(
      startInteriorOnFace(face, from.x, from.y, from.z) ||
      startCircleTouchesFace(face, from.x, from.y, radius)
    ){
      return true;
    }
  }
  return false;
}

/**
 * Test personal-space corridor along from→to for walk-check mesh hits.
 */
export function isStaticWalkClearOnAreaMesh(
  area: Area | undefined,
  from: Vector3,
  to: Vector3,
  options: {
    personalSpace?: number;
    hit?: WalkHitInfo;
    /** Kept for API compat; geometry path no longer depends on dense samples. */
    steps?: number;
    /**
     * Pre-gathered walk-check faces for this segment (skip second
     * getWalkCandidatesForBox when the caller already gathered).
     */
    candidateFaces?: OdysseyFace3[];
    /** Skip start-circle / enable dest-only escape (PlayerControl collide-and-slide). */
    softClearStartOverlap?: boolean;
    /**
     * Force dest-only tests even when room faces do not touch the start
     * capsule (sibling door/placeable already overlapping).
     */
    forceDestOnly?: boolean;
  } = {}
): StaticWalkBlockersMeshResult {
  if(!area) return { clear: true };
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  if(dist < 1e-8) return { clear: true };

  const perspace = options.personalSpace ?? 0.5;
  const radius = Math.max(0.05, perspace);
  const hit = options.hit;
  const expand = radius + 0.05;
  const softStart = !!options.softClearStartOverlap;
  const minX = Math.min(from.x, to.x) - expand;
  const maxX = Math.max(from.x, to.x) + expand;
  const minY = Math.min(from.y, to.y) - expand;
  const maxY = Math.max(from.y, to.y) + expand;
  if(typeof area.hasBlockingWalkFaceNear === "function" && !area.hasBlockingWalkFaceNear(minX, minY, maxX, maxY)){
    return { clear: true };
  }

  const queryBox = _queryBox.set(
    _queryMin.set(minX, minY, Math.min(from.z, to.z) - expand),
    _queryMax.set(maxX, maxY, Math.max(from.z, to.z) + expand)
  );

  // Room walk-check faces via area frame cache + per-wok AABB (not a full room loop).
  // walkFacesOnly:false — blockers are walkCheck && !walk; edges unused here.
  // Prefer caller-supplied faces (drive thin probe / walk-line) to avoid a second gather.
  let faces: OdysseyFace3[] | undefined = options.candidateFaces;
  if(!faces?.length && typeof area.getWalkCandidatesForBox === 'function' && area.rooms?.length){
    faces = area.getWalkCandidatesForBox(
      queryBox,
      { faces: _faceScratch },
      { edges: false, walkFacesOnly: false }
    ).faces;
  }

  // Soft-start escape: capsule already on a Nonwalk skirt — dest-only so
  // the corridor test cannot hold it there forever (m36aa perimeter graze).
  let startOverlapping = !!options.forceDestOnly;
  if(softStart && !startOverlapping && faces?.length){
    startOverlapping = areaBlockingFacesHaveStartOverlap(faces, from, perspace);
  }

  let clear = true;
  if(faces?.length){
    const nearest: NearestContact = { distance: Infinity };
    for(let i = 0, len = faces.length; i < len; i++){
      const face = faces[i];
      if(!isBlockingFace(face)) continue;
      if(!faceOverlapsCorridorAabb(face, minX, maxX, minY, maxY)) continue;
      const blocked = startOverlapping
        ? destOnlyHitsFace(face, to.x, to.y, to.z, radius, hit)
        : corridorHitsFace(
          face, from.x, from.y, to.x, to.y, from.z, to.z, radius, hit, nearest, softStart
        );
      if(!blocked) continue;
      clear = false;
      if(!hit || startOverlapping || nearest.distance < 0) break;
    }
  }

  // Placeable walkmeshes are tested by isStaticWalkClearDetailed (world
  // matrix + blocker grid). Their wok vertices are local-space, so they must
  // not be compared against this world-space corridor.

  return { clear };
}
