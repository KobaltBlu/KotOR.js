import { Box3, Matrix4, Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";
import { isLineOfSightBlockingFace } from "@engine/pathfinding/walkCheckMaterialMask";
import { isStaticWalkClearDetailed } from "@engine/pathfinding/staticWalkBlockers";
import { createWalkHitInfo } from "@engine/pathfinding/walkHitInfo";

/**
 * Approximate hasVisualLos (visual line of sight).
 *
 * order :
 * 1. static walk blockers detailed (…, personal_space=0.001, exclude source+target)
 * — static doors/placeables only (not room walk-check mesh)
 * 2. Per-room CheckAABBLineOfSight with los_material_mask
 * (`1 << (mat & 0x1f)` & mask — JS: surfacemat.lineofsight / blocksLineOfSight)
 *
 * @file visualLos.ts
 */

const _dir = new Vector3();
const _fromEye = new Vector3();
const _toEye = new Vector3();
const _hitPoint = new Vector3();
const _losBox = new Box3();
const _losFaceScratch: any[] = [];
const _toWalkmesh = new Matrix4();
const _localFrom = new Vector3();
const _localTo = new Vector3();
const _faceNormal = new Vector3();
const _edgeA = new Vector3();
const _edgeB = new Vector3();
const _crossing = new Vector3();

/** The line starts on the front side of the face, or on it, and comes out behind it, or ends on it. */
function entersFace(from: Vector3, to: Vector3, corners: Vector3[]): boolean {
  _edgeA.subVectors(corners[1], corners[0]);
  _edgeB.subVectors(corners[2], corners[1]);
  _faceNormal.crossVectors(_edgeA, _edgeB);
  if(_faceNormal.length() < 1e-8) return false;
  _faceNormal.normalize();
  const plane = _faceNormal.dot(corners[0]);
  const start = _faceNormal.dot(from) - plane;
  const end = _faceNormal.dot(to) - plane;
  if(start < 0 || end > 0 || start === end) return false;
  _crossing.lerpVectors(from, to, start / (start - end));
  return corners.every((corner, i) => {
    _edgeA.subVectors(corners[(i + 1) % 3], corner);
    _edgeB.subVectors(_crossing, corner);
    return _edgeA.cross(_edgeB).dot(_faceNormal) >= 0;
  });
}

/** Whether a face of a room's walkmesh that hides things stands in the line. */
function roomBlocksLine(wok: any, from: Vector3, to: Vector3): boolean {
  if(wok.matrixWorld) _toWalkmesh.copy(wok.matrixWorld).invert();
  else _toWalkmesh.identity();
  _localFrom.copy(from).applyMatrix4(_toWalkmesh);
  _localTo.copy(to).applyMatrix4(_toWalkmesh);
  const faces: any[] = wok.getFacesInBox?.(_losBox, _losFaceScratch) ?? wok.faces;
  return faces.some((face) => {
    if(!isLineOfSightBlockingFace(face)) return false;
    const corners = [wok.vertices[face.a], wok.vertices[face.b], wok.vertices[face.c]];
    return corners.every(Boolean) && entersFace(_localFrom, _localTo, corners);
  });
}

/**
 * True if eye-height visual LOS / hasVisualLos from→to succeeds.
 */
export function hasVisualLos(
  area: Area | undefined,
  from: Vector3,
  to: Vector3,
  options: {
    ignoreObject?: GameObject;
    ignoreSource?: GameObject;
    eyeHeight?: number;
    hitPoint?: Vector3;
    /** Leave placeables out: a crate or a console does not hide what stands behind it. */
    seePastPlaceables?: boolean;
    /**
     * A script's question, asked of the very points given, which often lie on
     * the floor: a face only blocks a line that comes in from its front.
     */
    exactPoints?: boolean;
  } = {}
): boolean {
  if(!area) return true;
  const eye = options.exactPoints ? 0 : options.eyeHeight ?? 1.5;
  const a = _fromEye.set(from.x, from.y, from.z + eye);
  const b = _toEye.set(to.x, to.y, to.z + eye);
  const dist = a.distanceTo(b);
  if(dist < 0.05 && !options.exactPoints) return true;

  const canMemoize = !options.hitPoint;
  const ignoreA = options.ignoreSource?.id ?? '';
  const ignoreB = options.ignoreObject?.id ?? '';
  const cacheKey = canMemoize
    ? [a.x, a.y, a.z, b.x, b.y, b.z, eye, ignoreA, ignoreB, options.seePastPlaceables ? 'p' : '', options.exactPoints ? 'x' : ''].map((value) =>
      typeof value === 'number' ? value.toFixed(3) : value
    ).join('|')
    : '';
  const losCache = canMemoize ? area.frameLosCache : undefined;
  if(losCache?.has(cacheKey)) return losCache.get(cacheKey)!;
  const finish = (result: boolean) => {
    losCache?.set(cacheKey, result);
    return result;
  };

  const ignoreIds: number[] = [];
  if(options.ignoreSource?.id != null) ignoreIds.push(options.ignoreSource.id);
  if(options.ignoreObject?.id != null) ignoreIds.push(options.ignoreObject.id);

  if(options.seePastPlaceables){
    for(const placeable of area.placeables ?? []) ignoreIds.push(placeable.id);
  }

  // step 1: static walk blockers (detailed) @ 0.001 (static objects)
  const walkHit = createWalkHitInfo();
  const detailed = isStaticWalkClearDetailed(area, a, b, {
    personalSpace: 0.001,
    ignoreObjectIds: ignoreIds.length ? ignoreIds : undefined,
    hit: walkHit,
    skipMesh: true,
    zBand: { min: Math.min(a.z, b.z), max: Math.max(a.z, b.z) },
  });
  if(!detailed.clear){
    if(options.hitPoint){
      if(walkHit.hitPoint && walkHit.hitPoint.lengthSq() > 0){
        options.hitPoint.copy(walkHit.hitPoint);
      }else{
        options.hitPoint.copy(b);
      }
    }
    return finish(false);
  }

  _dir.copy(b).sub(a).normalize();
  GameState.raycaster.ray.origin.copy(a);
  GameState.raycaster.ray.direction.copy(_dir);
  GameState.raycaster.far = dist;

  // step 2: CheckAABBLineOfSight / los_material_mask on room woks
  const rooms = area.rooms;
  if(!rooms?.length) return finish(true);
  _losBox.setFromPoints([a, b]).expandByScalar(0.05);

  if(options.exactPoints){
    return finish(!rooms.some((room) => {
      const wok = room?.collisionManager?.walkmesh;
      return !!wok?.faces?.length && roomBlocksLine(wok, a, b);
    }));
  }

  let bestDistSq = Infinity;
  let blocked = false;
  for(let r = 0; r < rooms.length; r++){
    const room = rooms[r];
    const wok = room?.collisionManager?.walkmesh;
    if(!wok?.aabbNodes?.length && !wok?.faces?.length) continue;
    const faces = wok.getFacesInBox?.(_losBox, _losFaceScratch) ?? wok.faces;
    if(!faces.length) continue;
    const intersects = wok.raycast
      ? wok.raycast(GameState.raycaster, faces)
      : undefined;
    if(!intersects) continue;
    for(let k = 0; k < intersects.length; k++){
      const hit = intersects[k];
      if(hit.distance >= dist) continue;
      const wokFace = (hit as any).face;
      // : only faces in los_material_mask
      if(wokFace && !isLineOfSightBlockingFace(wokFace)) continue;
      if(!wokFace) continue; // no metadata → skip (avoid false blocks)
      const d2 = hit.distance * hit.distance;
      if(d2 < bestDistSq){
        bestDistSq = d2;
        _hitPoint.copy(a).addScaledVector(_dir, hit.distance);
        blocked = true;
      }
    }
  }

  if(blocked){
    if(options.hitPoint) options.hitPoint.copy(_hitPoint);
    return finish(false);
  }
  return finish(true);
}
