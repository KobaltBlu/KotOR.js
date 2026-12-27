import { Box3, Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";
import { findWallInSight } from "@engine/pathfinding/wallInSight";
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
const millimetres = (value: number): number => Math.round(value * 1000);

/** A sight line's exact ends, and whether the rooms' walls block it. */
export interface WallSightLine { ax: number; ay: number; az: number; bx: number; by: number; bz: number; blocked: boolean }

/** Enough for everyone standing about; moving ends leave lines nobody asks for again. */
const WALL_MEMO_LIMIT = 512;

function remember(walls: Map<string, WallSightLine>, key: string, a: Vector3, b: Vector3, blocked: boolean): void {
  if(walls.size >= WALL_MEMO_LIMIT) walls.clear();
  walls.set(key, { ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, blocked });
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
    /** Glass and other see-through walls block too. */
    everySurface?: boolean;
    /** Let a wall block from behind too. Both games only count its front when one creature looks for another. */
    bothSides?: boolean;
  } = {}
): boolean {
  if(!area) return true;
  const eye = options.eyeHeight ?? 1.5;
  const a = _fromEye.set(from.x, from.y, from.z + eye);
  const b = _toEye.set(to.x, to.y, to.z + eye);
  const dist = a.distanceTo(b);
  if(dist === 0) return true;

  const canMemoize = !options.hitPoint;
  const ignoreA = options.ignoreSource?.id ?? '';
  const ignoreB = options.ignoreObject?.id ?? '';
  // To the millimetre; whole numbers join far faster than formatted decimals.
  const cacheKey = canMemoize
    ? `${millimetres(a.x)}|${millimetres(a.y)}|${millimetres(a.z)}|${millimetres(b.x)}|${millimetres(b.y)}|${millimetres(b.z)}|${millimetres(eye)}`
      + `|${ignoreA}|${ignoreB}|${options.seePastPlaceables ? 'p' : ''}|${options.bothSides ? 'b' : ''}|${options.everySurface ? 's' : ''}`
    : '';
  const losCache = canMemoize ? area.frameLosCache : undefined;
  const known = losCache?.get(cacheKey);
  if(known !== undefined) return known;
  const finish = (result: boolean) => {
    losCache?.set(cacheKey, result);
    return result;
  };

  // Two that stand still ask the same of the walls every frame. Behind one, nothing else matters.
  const walls = canMemoize ? area.wallLosMemo : undefined;
  const wallKey = walls
    ? `${millimetres(a.x)}|${millimetres(a.y)}|${millimetres(a.z)}|${millimetres(b.x)}|${millimetres(b.y)}|${millimetres(b.z)}`
      + `|${options.bothSides ? 'b' : ''}|${options.everySurface ? 's' : ''}`
    : '';
  const asked = walls?.get(wallKey);
  const wallsKnown = asked !== undefined && asked.ax === a.x && asked.ay === a.y && asked.az === a.z
    && asked.bx === b.x && asked.by === b.y && asked.bz === b.z;
  if(wallsKnown && asked.blocked) return finish(false);

  const ignoreIds: number[] = [];
  if(options.ignoreSource?.id != null) ignoreIds.push(options.ignoreSource.id);
  if(options.ignoreObject?.id != null) ignoreIds.push(options.ignoreObject.id);

  if(options.seePastPlaceables){
    for(const placeable of area.placeables ?? []) ignoreIds.push(placeable.id);
  }

  // step 1: static walk blockers (detailed) @ 0.001 (static objects)
  // Where it is blocked takes looking at every face, so only for who asks.
  const walkHit = options.hitPoint ? createWalkHitInfo() : undefined;
  const detailed = isStaticWalkClearDetailed(area, a, b, {
    personalSpace: 0.001,
    ignoreObjectIds: ignoreIds.length ? ignoreIds : undefined,
    hit: walkHit,
    skipMesh: true,
    zBand: { min: Math.min(a.z, b.z), max: Math.max(a.z, b.z) },
  });
  if(!detailed.clear){
    if(options.hitPoint){
      if(walkHit?.hitPoint && walkHit.hitPoint.lengthSq() > 0){
        options.hitPoint.copy(walkHit.hitPoint);
      }else{
        options.hitPoint.copy(b);
      }
    }
    return finish(false);
  }
  if(wallsKnown) return finish(true);

  // step 2: CheckAABBLineOfSight / los_material_mask on room woks
  const rooms = area.rooms;
  if(!rooms?.length) return finish(true);
  if(!options.bothSides){
    const wall = findWallInSight(rooms, a, b, _hitPoint, options.everySurface);
    if(walls) remember(walls, wallKey, a, b, wall);
    if(!wall) return finish(true);
    if(options.hitPoint) options.hitPoint.copy(_hitPoint);
    return finish(false);
  }

  _dir.copy(b).sub(a).normalize();
  GameState.raycaster.ray.origin.copy(a);
  GameState.raycaster.ray.direction.copy(_dir);
  GameState.raycaster.far = dist;
  _losBox.setFromPoints([a, b]).expandByScalar(0.05);

  let bestDistSq = Infinity;
  let blocked = false;
  for(let r = 0; r < rooms.length; r++){
    const room = rooms[r];
    const wok = room?.collisionManager?.walkmesh;
    if(!wok?.aabbNodes?.length && !wok?.faces?.length) continue;
    // A sight line passes a room or two; the rest have no face near it.
    if(wok.box && !wok.box.isEmpty() && !wok.box.intersectsBox(_losBox)) continue;
    const faces = wok.getFacesInBox?.(_losBox, _losFaceScratch) ?? wok.faces;
    if(!faces.length) continue;
    const intersects = wok.raycast
      ? wok.raycast(GameState.raycaster, faces, isLineOfSightBlockingFace)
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

  if(walls) remember(walls, wallKey, a, b, blocked);
  if(blocked){
    if(options.hitPoint) options.hitPoint.copy(_hitPoint);
    return finish(false);
  }
  return finish(true);
}
