import { Box3, Matrix4, Quaternion, Vector3 } from "@math";
import { Node } from "@gpu/scene/Node";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { startsWithRoom } from "@engine/module/area/roomLoopClips";

const _one = new Vector3(1, 1, 1);
const _vertex = new Vector3();

/**
 * What the game keeps of a room's model: its MDL, VIS state, world bounds and
 * walkmesh. The area view draws the room from the MDL (static bundles, plus a
 * live model for its moving parts), so nothing here is GPU-side.
 */
export class AreaRoomModel extends Node {
  /** The clips that play forever while the room is drawn. */
  readonly animLoops: OdysseyModelAnimation[];
  /** The room's walkmesh (also on its collision context). */
  wok?: OdysseyWalkMesh;

  /**
   * @param sourceModel the room's MDL
   * @param box the room's world bounds (the room's own box, shared)
   */
  constructor(readonly sourceModel: OdysseyModel, readonly box: Box3) {
    super();
    this.name = sourceModel.geometryHeader?.modelName ?? '';
    this.animLoops = sourceModel.animations.filter((clip) => startsWithRoom(clip.name));
  }

  get odysseyAnimations(): OdysseyModelAnimation[] {
    return this.sourceModel.animations;
  }

  /** Clip by name, lowercased. */
  getAnimation(name: string): OdysseyModelAnimation | undefined {
    const key = name.toLowerCase();
    return this.sourceModel.animations.find((clip) => (clip.name ?? '').toLowerCase() === key);
  }

  /** World bounds of the MDL's meshes at rest, written into `out`. */
  computeWorldBounds(out: Box3): Box3 {
    out.makeEmpty();
    this.updateWorldMatrix(true, false);
    const root = this.sourceModel.rootNode;
    if (root) expandByNode(root, this.matrixWorld, out);
    return out;
  }

  /**
   * The box that decides what stands in the room, written into `out`: its
   * meshes without background scenery. A room nobody can walk in (a sky) holds
   * nothing, so its box stays empty.
   */
  computeObjectBounds(out: Box3): Box3 {
    out.makeEmpty();
    const root = this.sourceModel.rootNode;
    if (!root || !hasFloor(root)) return out;
    this.updateWorldMatrix(true, false);
    expandByNode(root, this.matrixWorld, out, isForeground);
    return out;
  }
}

type MeshNode = OdysseyModelNode & { vertices?: ArrayLike<number>; backgroundGeometry?: boolean };

const isForeground = (node: MeshNode): boolean => !node.backgroundGeometry;

function hasFloor(node: OdysseyModelNode): boolean {
  return (node.nodeType & OdysseyModelNodeType.AABB) === OdysseyModelNodeType.AABB || (node.children ?? []).some(hasFloor);
}

function expandByNode(node: OdysseyModelNode, parentWorld: Matrix4, out: Box3, counts?: (node: MeshNode) => boolean): void {
  const world = new Matrix4().compose(
    node.position as Vector3,
    node.quaternion as Quaternion,
    _one,
  ).premultiply(parentWorld);
  const vertices = (node as MeshNode).vertices;
  if (vertices?.length && (!counts || counts(node))) {
    for (let i = 0; i + 2 < vertices.length; i += 3) {
      out.expandByPoint(_vertex.set(vertices[i], vertices[i + 1], vertices[i + 2]).applyMatrix4(world));
    }
  }
  for (const child of node.children ?? []) expandByNode(child, world, out, counts);
}
