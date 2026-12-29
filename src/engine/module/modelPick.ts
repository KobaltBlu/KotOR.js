import { Matrix4, Vector3 } from "@math";
import type { Ray } from "@math";
import type { Node } from "@gpu/scene/Node";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { AnimMeshShape } from "@engine/odyssey/AnimMeshShape";
import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";

/** A model faded to this opacity or less lets the mouse through. */
export const PICK_MIN_OPACITY = 0.25;

const _inverse = new Matrix4();
const _from = new Vector3();
const _dir = new Vector3();

type PickNode = Node & { odysseyModelNode?: OdysseyModelNode; animMesh?: AnimMeshShape; opacity?: number };

/**
 * How far along `ray` a model is hit, or Infinity. As in both games the ray
 * meets the front of the model's own triangles, parts that are never drawn
 * included: a creature is hit on the solid shapes of its bones, not on its
 * skin. Lightsaber blades are never hit. Whatever hangs from the model (a
 * head, a weapon) counts as part of it, unless `skip` leaves it out.
 */
export function rayHitModel(ray: Ray, model: Node, maxDistance = Infinity, skip?: (node: Node) => boolean): number {
  const node = model as PickNode;
  if(skip?.(node)) return Infinity;
  if(!node.visible || (node.opacity ?? 1) <= PICK_MIN_OPACITY) return Infinity;
  const source = node.odysseyModelNode;
  let nearest = maxDistance;
  let hit = false;
  if(source && isPickable(source)){
    node.updateWorldMatrix(true, false);
    const distance = rayHitMesh(ray, source as OdysseyModelNodeMesh, node.matrixWorld, node.animMesh?.positions);
    if(distance < nearest){
      nearest = distance;
      hit = true;
    }
  }
  for(const child of node.children){
    const distance = rayHitModel(ray, child, nearest, skip);
    if(distance < nearest){
      nearest = distance;
      hit = true;
    }
  }
  return hit ? nearest : Infinity;
}

function isPickable(source: OdysseyModelNode): boolean {
  const type = source.type;
  return !!(type & OdysseyModelNodeType.Mesh)
    && !(type & OdysseyModelNodeType.Skin)
    && !(type & OdysseyModelNodeType.Saber);
}

/** Distance along the world ray to the nearest front face of one mesh, in the shape an animated one is in now. */
function rayHitMesh(ray: Ray, mesh: OdysseyModelNodeMesh, matrixWorld: Matrix4, shape?: Float32Array): number {
  const vertices = shape ?? mesh.vertices, faces = mesh.faceIndices, count = mesh.faceCount | 0;
  if(!vertices?.length || !faces || !count) return Infinity;
  // The direction keeps the ray's scale, so distances stay in world units.
  _inverse.copy(matrixWorld).invert();
  _from.copy(ray.origin).applyMatrix4(_inverse);
  _dir.copy(ray.origin).add(ray.direction).applyMatrix4(_inverse).sub(_from);
  // The stored box is around the mesh at rest.
  const box = shape ? undefined : mesh.boundingBox;
  if(box?.min && box?.max && !crossesBox(_from, _dir, box.min, box.max)) return Infinity;

  const fx = _from.x, fy = _from.y, fz = _from.z, dx = _dir.x, dy = _dir.y, dz = _dir.z;
  let nearest = Infinity;
  for(let i = 0; i < count; i++){
    const a = faces[i * 3] * 3, b = faces[i * 3 + 1] * 3, c = faces[i * 3 + 2] * 3;
    const ax = vertices[a], ay = vertices[a + 1], az = vertices[a + 2];
    const ux = vertices[b] - ax, uy = vertices[b + 1] - ay, uz = vertices[b + 2] - az;
    const vx = vertices[c] - ax, vy = vertices[c + 1] - ay, vz = vertices[c + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const facing = -(dx * nx + dy * ny + dz * nz);
    if(!(facing > 0)) continue;
    const ox = fx - ax, oy = fy - ay, oz = fz - az;
    const distance = (ox * nx + oy * ny + oz * nz) / facing;
    if(!(distance >= 0) || distance >= nearest) continue;
    const qx = dy * oz - dz * oy, qy = dz * ox - dx * oz, qz = dx * oy - dy * ox;
    const s = (qx * vx + qy * vy + qz * vz) / -facing;
    const t = (qx * ux + qy * uy + qz * uz) / facing;
    if(s < 0 || t < 0 || s + t > 1) continue;
    nearest = distance;
  }
  return nearest;
}

function crossesBox(from: Vector3, dir: Vector3, min: Vector3, max: Vector3): boolean {
  let near = 0, far = Infinity;
  for(const axis of ['x', 'y', 'z'] as const){
    if(dir[axis] === 0){
      if(from[axis] < min[axis] || from[axis] > max[axis]) return false;
      continue;
    }
    const a = (min[axis] - from[axis]) / dir[axis], b = (max[axis] - from[axis]) / dir[axis];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if(near > far) return false;
  }
  return true;
}
