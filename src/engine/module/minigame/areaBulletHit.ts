import { Box3, Matrix4, Ray, Raycaster, Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";

/**
 * Turret shots against the ordinary area around the turret.
 *
 * In TSL's Peragus hangar (107PER) the targets are the area's own creatures,
 * not minigame enemies. A shot there stops at the area's walkmesh, and a shot
 * that reaches a creature or placeable is reported to its user-defined script.
 *
 * @file areaBulletHit.ts
 */

/** The one module whose turret shots reach the area's own objects. */
export const AREA_BULLET_MODULE = '107per';

/**
 * How far each body part's box is widened. It grows with the follow camera's
 * distance (0.2 per 15 m); this is its size at the usual 3.2 m.
 */
export const BULLET_BOX_MARGIN = 3.2 * 0.2 / 15;

/** Skinned meshes and lightsaber blades have no box to hit; a body is hit through its bones' meshes. */
const NOT_SOLID = OdysseyModelNodeType.Skin | OdysseyModelNodeType.Saber;

const _raycaster = new Raycaster();
const _inverse = new Matrix4();
const _from = new Vector3();
const _to = new Vector3();
const _ray = new Ray();
const _box = new Box3();
const _point = new Vector3();

/** True when the shot crosses any walkmesh face of the area, walkable or not. */
export function shotHitsWalkmesh(area: Area, from: Vector3, to: Vector3): boolean {
  const length = from.distanceTo(to);
  if(!(length > 0)){ return false; }
  _raycaster.ray.origin.copy(from);
  _raycaster.ray.direction.copy(to).sub(from).normalize();
  _raycaster.near = 0;
  _raycaster.far = length;
  return (area.rooms ?? []).some(
    (room) => !!room?.collisionManager?.walkmesh?.raycast(_raycaster).length
  );
}

/** Mesh data a model node keeps, drawn or not. */
interface PartMesh {
  nodeType: number;
  vertices?: ArrayLike<number>;
  boundingBox?: { min: Vector3; max: Vector3 };
}

/** True when the shot passes through the box of any solid part of the model. */
export function shotHitsModel(model: any, from: Vector3, to: Vector3): boolean {
  if(!model?.traverse){ return false; }
  model.updateWorldMatrix?.(true, false);
  model.updateMatrixWorld?.(true);
  let hit = false;
  model.traverse((node: any) => {
    if(hit){ return; }
    const mesh = node.odysseyModelNode as PartMesh | undefined;
    if(!mesh?.vertices?.length || !mesh.boundingBox || (mesh.nodeType & NOT_SOLID)){ return; }
    _inverse.copy(node.matrixWorld).invert();
    _from.copy(from).applyMatrix4(_inverse);
    _to.copy(to).applyMatrix4(_inverse);
    _box.min.copy(mesh.boundingBox.min).subScalar(BULLET_BOX_MARGIN);
    _box.max.copy(mesh.boundingBox.max).addScalar(BULLET_BOX_MARGIN);
    if(_box.containsPoint(_from)){ hit = true; return; }
    const length = _from.distanceTo(_to);
    if(!(length > 0)){ return; }
    _ray.origin.copy(_from);
    _ray.direction.copy(_to).sub(_from).normalize();
    hit = !!_ray.intersectBox(_box, _point) && _point.distanceTo(_from) <= length;
  });
  return hit;
}

/** The first creature outside the party, or placeable, that the shot passes through. */
export function findShotTarget(area: Area, from: Vector3, to: Vector3): GameObject | undefined {
  const outsideParty = (area.creatures ?? []).filter((creature) => !creature.isPartyMember());
  const targets = [...outsideParty, ...(area.placeables ?? [])] as unknown as GameObject[];
  return targets.find((target) => shotHitsModel(target.model, from, to));
}
