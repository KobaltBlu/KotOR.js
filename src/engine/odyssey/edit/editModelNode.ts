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
import { OdysseyModelEmitterFlag } from "@core/enums/odyssey/OdysseyModelEmitterFlag";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelNodeEmitter } from "@engine/odyssey/OdysseyModelNodeEmitter";
import { controllerTypeToAscii } from "@engine/odyssey/export/odysseyModelAsciiValues";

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

/** A one-row key a node holds among its controllers for a value that isn't in its header (a light's colour, an emitter's birth rate). */
export interface RestKey {
  type: number;
  /** The value's name, as an ASCII model writes it. */
  label: string;
  /** One value, or three (a colour or a vector). */
  values: number[];
}

/** The node's rest keys, apart from its position and orientation. */
export function restKeys(node: OdysseyModelNode): RestKey[] {
  const keys: RestKey[] = [];
  for(const [type, controller] of node.controllers){
    if(type === OdysseyModelControllerType.Position || type === OdysseyModelControllerType.Orientation) continue;
    const frame = controller?.data?.[0];
    if(!frame) continue;
    const columns = ((controller as { columnCount?: number }).columnCount ?? 0) & 15;
    const vector = columns >= 3 || (columns === 0 && typeof frame.value !== 'number' && typeof frame.x === 'number');
    keys.push({
      type,
      label: controllerTypeToAscii(type, node.nodeType),
      values: vector ? [frame.x ?? 0, frame.y ?? 0, frame.z ?? 0] : [Number(frame.value ?? 0)],
    });
  }
  return keys;
}

/** Set one of the node's rest keys (see {@link restKeys}). */
export function setRestKey(node: OdysseyModelNode, type: number, values: number[]): void {
  const frame = node.controllers.get(type)?.data?.[0];
  if(!frame) throw new Error(`The node has no ${controllerTypeToAscii(type, node.nodeType)} key.`);
  if(values.length >= 3){
    frame.x = values[0];
    frame.y = values[1];
    frame.z = values[2];
  }else{
    frame.value = values[0];
  }
}

/** A name a node can take: one word, up to 32 characters. */
export function isNodeName(name: string): boolean {
  return /^[^\s]{1,32}$/.test(String(name ?? ""));
}

/**
 * Rename a node. The model's name list and the animations' nodes of the
 * same name follow, so the animations still move it.
 */
export function renameNode(model: OdysseyModel, node: OdysseyModelNode, name: string): void {
  const next = String(name ?? "").trim().toLowerCase();
  if(!isNodeName(next)) throw new Error(`"${name}" isn't a node name (one word, up to 32 characters).`);
  const old = String(node.name ?? "").toLowerCase();
  if(next === old) return;
  if(model.nodes.has(next)) throw new Error(`The model already has a node named "${next}".`);
  node.name = next;
  model.nodes.delete(old);
  model.nodes.set(next, node);
  if(model.names?.length){
    const index = typeof node.nameIndex === 'number' && String(model.names[node.nameIndex] ?? "").toLowerCase() === old
      ? node.nameIndex
      : model.names.findIndex((n) => String(n).toLowerCase() === old);
    if(index >= 0){
      model.names[index] = next;
      (model.writtenNames ??= [])[index] = String(name).trim();
    }
  }
  for(const animation of model.animations ?? []){
    for(const animationNode of animation.nodes ?? []){
      if(String(animationNode.name ?? "").toLowerCase() === old) animationNode.name = next;
    }
    if(String(animation.animRoot ?? "").toLowerCase() === old) animation.animRoot = next;
  }
}

/** Turn one of an emitter's flags on or off (the flag word and the flags it's read into). */
export function setEmitterFlag(emitter: OdysseyModelNodeEmitter, flag: OdysseyModelEmitterFlag, on: boolean): void {
  emitter.nFlags = on ? (emitter.nFlags ?? 0) | flag : (emitter.nFlags ?? 0) & ~flag;
  const names: [OdysseyModelEmitterFlag, keyof OdysseyModelNodeEmitter["flags"]][] = [
    [OdysseyModelEmitterFlag.P2P, 'isP2P'],
    [OdysseyModelEmitterFlag.P2P_SEL, 'isP2PSel'],
    [OdysseyModelEmitterFlag.AFFECTED_WIND, 'affectedByWind'],
    [OdysseyModelEmitterFlag.TINTED, 'isTinted'],
    [OdysseyModelEmitterFlag.BOUNCE, 'canBounce'],
    [OdysseyModelEmitterFlag.RANDOM, 'isRandom'],
    [OdysseyModelEmitterFlag.INHERIT, 'canInherit'],
    [OdysseyModelEmitterFlag.INHERIT_VEL, 'canInheritVelocity'],
    [OdysseyModelEmitterFlag.INHERIT_LOCAL, 'canInheritLocal'],
    [OdysseyModelEmitterFlag.SPLAT, 'canSplat'],
    [OdysseyModelEmitterFlag.INHERIT_PART, 'canInheritPart'],
    [OdysseyModelEmitterFlag.DEPTH_TEXTURE, 'isDepthTexture'],
  ];
  for(const [bit, key] of names){
    if(bit === flag && emitter.flags) (emitter.flags as any)[key] = on;
  }
}
