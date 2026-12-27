import { Raycaster, Sphere, Vector3 } from "@math";
import type { Node } from "@gpu/scene/Node";
import { rayHitModel } from "@engine/module/modelPick";
import { OdysseyModelClass } from "@core/enums/odyssey/OdysseyModelClass";
import type { Area } from "@engine/module/area/Area";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { OdysseyFace3 } from "@engine/render/odyssey/OdysseyFace3";
import { GameState } from "@engine/runtime/GameState";

const _dir = new Vector3();
const _sphere = new Sphere();

/** surfacemat.2da row of the surfaces that only mark a trigger. */
const TRIGGER_SURFACE = 30;

/** Every room surface blocks the line but trigger outlines: floors too. */
const blocksLine = (face: OdysseyFace3): boolean => face.materialIndex !== TRIGGER_SURFACE;

/** Effect models and rippling (stealthed) ones let the line through. */
const letsLineThrough = (node: Node): boolean => {
  const model = node as Node & { modelHeader?: { classification?: unknown }; distortion?: boolean };
  return !!model.distortion || (Number(model.modelHeader?.classification ?? 0) & (OdysseyModelClass.EFFECT | OdysseyModelClass.TILE)) !== 0;
};

/** Whether the line comes near an object at all. Poses reach past the resting bounds. */
function linePassesNear(raycaster: Raycaster, object: GameObject): boolean {
  const { box } = object;
  if(!box || box.isEmpty()) return true;
  const sphere = box.getBoundingSphere(_sphere);
  const reach = sphere.radius * 1.5 + 0.5;
  return raycaster.ray.distanceSqToPoint(sphere.center) <= reach * reach;
}

/**
 * Whether anything stands between two points of the scene, as both games
 * check it for lens flares: the rooms' walkmeshes and the shapes of every
 * creature, door (open or not) and placeable. Only faces turned towards
 * `from` count.
 *
 * @returns true when the segment is occluded
 */
export function sceneHitCheckSegment(
  area: Area | undefined | null,
  from: Vector3,
  to: Vector3,
  raycaster: Raycaster = GameState.raycaster,
): boolean {
  if(!area){
    return false;
  }

  const dist = from.distanceTo(to);
  if(dist < 1e-4){
    return false;
  }

  _dir.copy(to).sub(from).normalize();
  raycaster.set(from, _dir);
  raycaster.far = dist;

  for(const room of area.rooms ?? []){
    const wok = room?.collisionManager?.walkmesh;
    if(!wok?.faces?.length) continue;
    const hits = wok.raycast(raycaster, wok.faces, blocksLine) ?? [];
    if(hits.some((hit) => ((hit.face as OdysseyFace3 | undefined)?.normal?.dot(_dir) ?? -1) < 0)) return true;
  }

  const objects = new Set<GameObject>([
    ...(GameState.PartyManager?.party ?? []),
    ...(area.creatures ?? []),
    ...(area.placeables ?? []),
    ...(area.doors ?? []),
  ]);
  for(const object of objects){
    if(!object?.model || !linePassesNear(raycaster, object)) continue;
    if(rayHitModel(raycaster.ray, object.model, dist, letsLineThrough) < dist) return true;
  }
  return false;
}
