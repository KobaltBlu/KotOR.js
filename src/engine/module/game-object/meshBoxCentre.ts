import { Quaternion, Vector3 } from "@math";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";

/** The parts of a model node this needs (rest pose, mesh data, children). */
export interface MeshBoxSourceNode {
  nodeType?: number;
  position?: { x: number; y: number; z: number };
  quaternion?: { x: number; y: number; z: number; w: number };
  vertices?: ArrayLike<number>;
  indices?: ArrayLike<number>;
  children?: MeshBoxSourceNode[];
}

/**
 * Centre of a model's mesh bounds in model space, at rest pose.
 *
 * Both games build this box once when a model loads, from every mesh node
 * that has vertices (hidden meshes included, lightsaber blades left out),
 * and put the reticle of an object with no look-at hook at its centre.
 * Returns null when the model has no mesh vertices.
 */
export function meshBoxCentre(root: MeshBoxSourceNode | undefined, out = new Vector3()): Vector3 | null {
  if(!root) return null;
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const vertex = new Vector3();
  let found = false;

  const walk = (node: MeshBoxSourceNode, parentPos: Vector3, parentRot: Quaternion) => {
    const pos = new Vector3();
    if(node.position) pos.set(node.position.x, node.position.y, node.position.z);
    pos.applyQuaternion(parentRot).add(parentPos);
    const rot = parentRot.clone();
    if(node.quaternion) rot.multiply(new Quaternion(node.quaternion.x, node.quaternion.y, node.quaternion.z, node.quaternion.w));

    const type = node.nodeType ?? 0;
    const vertices = node.vertices;
    if((type & OdysseyModelNodeType.Mesh) && !(type & OdysseyModelNodeType.Saber) && vertices && vertices.length >= 3){
      // Faces name the vertices the box takes in; without face data, every vertex.
      const indices = node.indices && node.indices.length ? node.indices : null;
      const count = indices ? indices.length : Math.floor(vertices.length / 3);
      for(let i = 0; i < count; i++){
        const v = indices ? indices[i] : i;
        if(v * 3 + 2 >= vertices.length) continue;
        vertex.set(vertices[v * 3], vertices[v * 3 + 1], vertices[v * 3 + 2]).applyQuaternion(rot).add(pos);
        min.min(vertex);
        max.max(vertex);
        found = true;
      }
    }
    for(const child of node.children ?? []) walk(child, pos, rot);
  };

  walk(root, new Vector3(), new Quaternion());
  if(!found) return null;
  return out.copy(min).add(max).multiplyScalar(0.5);
}
