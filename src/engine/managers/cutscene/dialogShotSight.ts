import { Box3, Matrix4, Raycaster, Vector3 } from "@math";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import type { OdysseyFace3 } from "@engine/render/odyssey/OdysseyFace3";
import type { Area } from "@engine/module/area/Area";
import type { GameObject } from "@engine/module/game-object/GameObject";

/**
 * Whether something stands between a speaker and a dialogue camera: the rooms'
 * walkmeshes, or the model of any door, placeable or creature. A face counts
 * only when the line meets it from its front.
 */

const _raycaster = new Raycaster();
const _direction = new Vector3();
const _localEnd = new Vector3();
const _point = new Vector3();
const _inverse = new Matrix4();
const _box = new Box3();
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();

/** Nothing in the way, a room's walkmesh, or an object nearer than any walkmesh hit. */
export enum DialogShotHit {
  NONE = 0,
  ROOM = 1,
  OBJECT = 2,
}

export function dialogShotHit(
  area: Area | undefined,
  party: GameObject[],
  from: Vector3,
  to: Vector3,
  ignore: (GameObject | undefined)[],
): DialogShotHit {
  return firstHit(area, party, from, to, ignore).hit;
}

/** How far along the line the first thing in its way is, or undefined when nothing is. */
export function dialogShotHitDistance(
  area: Area | undefined,
  party: GameObject[],
  from: Vector3,
  to: Vector3,
  ignore: (GameObject | undefined)[],
): number | undefined {
  const { hit, distance } = firstHit(area, party, from, to, ignore);
  return hit === DialogShotHit.NONE ? undefined : distance;
}

function firstHit(
  area: Area | undefined,
  party: GameObject[],
  from: Vector3,
  to: Vector3,
  ignore: (GameObject | undefined)[],
): { hit: DialogShotHit; distance: number } {
  const length = from.distanceTo(to);
  if(!area || length < 1e-4){ return { hit: DialogShotHit.NONE, distance: length }; }

  const direction = _direction.copy(to).sub(from).normalize();
  _raycaster.set(from, direction);
  _raycaster.far = length;

  let hit = DialogShotHit.NONE;
  let distance = length;
  const facesStart = (face: OdysseyFace3) => face.normal.dot(direction) < 0;
  for(const room of area.rooms || []){
    const walkmesh = room?.collisionManager?.walkmesh;
    if(!walkmesh?.aabbNodes?.length){ continue; }
    for(const found of walkmesh.raycast(_raycaster, walkmesh.faces, facesStart)){
      hit = DialogShotHit.ROOM;
      distance = Math.min(distance, found.distance);
    }
  }

  const objects = new Set<GameObject>([
    ...(area.doors || []), ...(area.placeables || []), ...(area.creatures || []), ...party,
  ]);
  for(const object of objects){
    if(ignore.includes(object)){ continue; }
    const found = modelHit(object?.model, from, distance);
    if(found > distance){ continue; }
    hit = DialogShotHit.OBJECT;
    distance = found;
  }
  return { hit, distance };
}

/** How far along the current direction the line from `from` meets the model, or Infinity when it doesn't within `length`. */
function modelHit(model: GameObject['model'] | undefined, from: Vector3, length: number): number {
  if(!model || model.visible === false || model.distortion){ return Infinity; }
  model.updateWorldMatrix?.(true, false);
  model.updateMatrixWorld?.(true);

  let found = Infinity;
  model.traverse((node: any) => {
    const mesh = node.odysseyModelNode as OdysseyModelNodeMesh | undefined;
    if(!mesh?.vertices?.length || !mesh.faceIndices?.length){ return; }
    // Skins and lightsaber blades never block a shot.
    if(mesh.nodeType & OdysseyModelNodeType.Skin){ return; }
    if((mesh.nodeType & OdysseyModelNodeType.Saber) === OdysseyModelNodeType.Saber){ return; }
    found = Math.min(found, meshHit(mesh, node.matrixWorld, from, length));
  });
  return found;
}

function meshHit(mesh: OdysseyModelNodeMesh, matrixWorld: Matrix4, from: Vector3, length: number): number {
  _inverse.copy(matrixWorld).invert();
  const ray = _raycaster.ray.clone();
  _localEnd.copy(from).addScaledVector(ray.direction, length).applyMatrix4(_inverse);
  ray.origin.copy(from).applyMatrix4(_inverse);
  ray.direction.copy(_localEnd).sub(ray.origin).normalize();
  if(mesh.boundingBox){
    _box.min.copy(mesh.boundingBox.min);
    _box.max.copy(mesh.boundingBox.max);
    if(!ray.intersectsBox(_box)){ return Infinity; }
  }

  const localLength = ray.origin.distanceTo(_localEnd);
  let nearest = Infinity;
  const { vertices, faceIndices } = mesh;
  const corner = (index: number, out: Vector3) =>
    out.set(vertices[index * 3], vertices[index * 3 + 1], vertices[index * 3 + 2]);
  for(let i = 0; i + 2 < faceIndices.length; i += 3){
    corner(faceIndices[i], _a);
    corner(faceIndices[i + 1], _b);
    corner(faceIndices[i + 2], _c);
    if(ray.intersectTriangle(_a, _b, _c, true, _point)){
      const distance = _point.distanceTo(ray.origin);
      if(distance <= localLength){ nearest = Math.min(nearest, length * distance / localLength); }
    }
  }
  return nearest;
}
