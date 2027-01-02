/**
 * Number a model's nodes for the supermodel it takes animations from.
 *
 * A clip moves the node that has its bone's number, so a model with a
 * supermodel shares one run of numbers with it: a node standing for one of
 * the supermodel's has that one's number, and the model's other nodes have
 * numbers past all of the supermodel's. The model's node count is the length
 * of the run. Without a supermodel, a node's number is its place in the
 * model's name list.
 *
 * @file numberNodes.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";

const named = (name: unknown) => String(name ?? '').toLowerCase();

/** Whether the model names a supermodel. */
export function hasSupermodel(model: OdysseyModel): boolean {
  const name = named(model.modelHeader?.superModelName);
  return !!name && name !== 'null';
}

/** Number the model's nodes, and its clips' bones, to go with `supermodel` (or with none). */
export function numberNodes(model: OdysseyModel, supermodel?: OdysseyModel): void {
  if(!model.rootNode) return;
  const past = supermodel?.rootNode ? (supermodel.geometryHeader?.nodeCount ?? 0) + 1 : 0;
  const before = new Map<number, number>(), byName = new Map<string, number>();
  let count = 0;

  const number = (node: OdysseyModelNode, like?: OdysseyModelNode) => {
    count++;
    const own = node.nameIndex ?? Math.max(0, (model.names ?? []).findIndex((name) => named(name) === named(node.name)));
    const next = like ? like.nodeNumber : past + own;
    if(typeof node.nodeNumber === 'number') before.set(node.nodeNumber, next);
    if(!byName.has(named(node.name))) byName.set(named(node.name), next);
    node.nodeNumber = next;
    // An id is made from the number.
    node.uuid = '';
    for(const child of node.children ?? []){
      number(child, like?.children?.find((each) => named(each.name) === named(child.name)));
    }
  };
  number(model.rootNode, supermodel?.rootNode);

  const bone = (node: OdysseyModelAnimationNode) => {
    const next = (typeof node.nodeNumber === 'number' ? before.get(node.nodeNumber) : undefined) ?? byName.get(named(node.name));
    // A bone the model lacks moves nothing in it, and mustn't take the number of a node that it has.
    node.nodeNumber = next ?? past + (model.names?.length ?? 0) + (node.nameIndex ?? 0);
    node.uuid = '';
    (node.children as OdysseyModelAnimationNode[] | undefined)?.forEach(bone);
  };
  for(const animation of model.animations ?? []) if(animation.rootNode) bone(animation.rootNode);

  if(model.geometryHeader) model.geometryHeader.nodeCount = count + past;
  for(const animation of model.animations ?? []) animation.nodeCount = count + past;
}
