import { Matrix4 } from "@math";

/**
 * Skin bone tables shared by every renderer: GatherBones DFS order and
 * palette slot resolution (bone_parts[slot] indexes the DFS order).
 */

/** A node the GatherBones walk can visit (three or @gpu). */
export interface SkinBoneNode {
  name: string;
  children: readonly SkinBoneNode[];
  odysseyModelNode?: { nameIndex?: number };
}

export interface IOdysseyGatherBonesDfs<T extends SkinBoneNode = SkinBoneNode> {
  /** Nodes in GatherBones / hierarchy DFS order. */
  dfsNodes: T[];
  /** nameIndex → index into dfsNodes / qbone_ref_inv. */
  dfsIndexByNameIndex: number[];
}

/**
 * Build GatherBones DFS order for a model's geometry nodes.
 * Only includes Object3Ds whose odysseyModelNode.nameIndex maps to names[nameIndex]
 * (keeps head/weapon attaches out of another model's table).
 *
 * bone_parts[slot] and QBone/TBone are parallel to this DFS order
 * (/ FindPartIndexDFS / ExecuteSkinTransforms).
 * On p_bastilabb nameIndex ≠ DFS for leg bones — bind must use DFS, not nameIndex.
 */
export function buildGatherBonesDfsOrder<T extends SkinBoneNode>(
  root: T,
  names: string[],
): IOdysseyGatherBonesDfs<T> {
  const dfsNodes: T[] = [];
  const dfsIndexByNameIndex: number[] = [];

  const walk = (obj: T) => {
    const odysseyNode = obj.odysseyModelNode;
    if(odysseyNode && typeof odysseyNode.nameIndex === 'number' && odysseyNode.nameIndex >= 0){
      const nameIndex = odysseyNode.nameIndex;
      // First-wins: head/weapon attaches can share nameIndex namespaces that collide
      // with body names (e.g. cutscenedummy). Do not overwrite body DFS slots.
      if(names[nameIndex] === obj.name && typeof dfsIndexByNameIndex[nameIndex] === 'undefined'){
        dfsIndexByNameIndex[nameIndex] = dfsNodes.length;
        dfsNodes.push(obj);
      }
    }
    const children = obj.children;
    for(let i = 0; i < children.length; i++){
      walk(children[i] as T);
    }
  };
  walk(root);

  return { dfsNodes, dfsIndexByNameIndex };
}

/**
 * Resolve a skin palette slot: bone_parts[slot] is a GatherBones DFS index.
 * Bone Object3D and QBone/TBone inverse both come from that DFS index.
 */
export function resolveSkinBoneSlot<T>(
  dfsIndex: number,
  dfsNodes: (T | undefined)[],
  inverseMats: Matrix4[],
  dfsNodeCount: number,
  slotIndex?: number,
): { bone: T | undefined; inverse: Matrix4 } {
  if(dfsIndex === 0xFFFF || dfsIndex < 0 || dfsIndex >= dfsNodeCount){
    return { bone: undefined, inverse: new Matrix4() };
  }
  const bone = dfsNodes[dfsIndex];
  if(typeof bone === 'undefined'){
    return { bone: undefined, inverse: new Matrix4() };
  }
  if(dfsIndex < inverseMats.length){
    return { bone, inverse: inverseMats[dfsIndex] ?? new Matrix4() };
  }
  // Odd files: inverses sized to palette slots rather than DFS/node list
  if(typeof slotIndex === 'number' && slotIndex >= 0 && slotIndex < inverseMats.length){
    return { bone, inverse: inverseMats[slotIndex] ?? new Matrix4() };
  }
  return { bone, inverse: new Matrix4() };
}

