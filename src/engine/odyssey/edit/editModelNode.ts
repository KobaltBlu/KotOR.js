/**
 * Edits to a model's nodes as they rest, outside any animation.
 *
 * A node's resting place is written twice in a binary model: in the node's
 * own header and as a one-row position and orientation key among its
 * controllers. An edit sets both, so the two never disagree.
 *
 * @file editModelNode.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";

export interface RestPosition { x: number; y: number; z: number }
export interface RestOrientation { x: number; y: number; z: number; w: number }

/** Move a node where it rests, relative to its parent. */
export function setNodeRestPosition(node: OdysseyModelNode, position: RestPosition): void {
  node.position.x = position.x;
  node.position.y = position.y;
  node.position.z = position.z;
  const key = node.controllers.get(OdysseyModelControllerType.Position)?.data?.[0];
  if(key){
    key.x = position.x;
    key.y = position.y;
    key.z = position.z;
  }
}

/** Turn a node where it rests, relative to its parent. */
export function setNodeRestOrientation(node: OdysseyModelNode, orientation: RestOrientation): void {
  node.quaternion.x = orientation.x;
  node.quaternion.y = orientation.y;
  node.quaternion.z = orientation.z;
  node.quaternion.w = orientation.w;
  const key = node.controllers.get(OdysseyModelControllerType.Orientation)?.data?.[0];
  if(key){
    key.x = orientation.x;
    key.y = orientation.y;
    key.z = orientation.z;
    key.w = orientation.w;
  }
}

/** A model file's name without its extension (`c_bantha.mdl.ascii` → `c_bantha`). */
export function modelFileStem(filename: string): string {
  const base = String(filename ?? "").replace(/\\/g, "/").split("/").pop() ?? "";
  return base.replace(/\.mdl\.ascii$/i, "").replace(/\.(mdl|mdx|ascii)$/i, "");
}
