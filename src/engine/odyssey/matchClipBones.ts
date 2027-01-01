import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";

/** The number a file gives a bone that no clip moves. */
const NO_NUMBER = 0xffff;

/** Models written as text have no node numbers, so their names stand in. */
function isSameBone(node: OdysseyModelNode, bone: OdysseyModelAnimationNode): boolean {
  if(typeof node.nodeNumber !== "number" || typeof bone.nodeNumber !== "number"){
    return (node.name ?? "").toLowerCase() === (bone.name ?? "").toLowerCase();
  }
  return node.nodeNumber === bone.nodeNumber && node.nodeNumber !== NO_NUMBER && node.nodeNumber >= 0;
}

/** The part of a model its clips may move: this node and everything below it. */
export function animationRootOf(model: OdysseyModel): OdysseyModelNode {
  if(model.animationRoot) return model.animationRoot;
  const offset = model.modelHeader?.animRootOffset;
  const find = (node: OdysseyModelNode): OdysseyModelNode | undefined => {
    if(node.nodePosition === offset) return node;
    for(const child of node.children){
      const found = find(child);
      if(found) return found;
    }
    return undefined;
  };
  return (offset ? find(model.rootNode) : undefined) ?? model.rootNode;
}

/** A model's nodes by the clip that moves them: bone, node, bone, node... Creatures of one build share these. */
const knownPairs = new WeakMap<OdysseyModel, WeakMap<OdysseyModelAnimationNode, (OdysseyModelAnimationNode | OdysseyModelNode)[]>>();

/** {@link matchClipBones}, worked out once for each model and clip. For models that no longer change. */
export function matchClipBonesOnce(
  model: OdysseyModel, clip: OdysseyModelAnimation,
  visit: (bone: OdysseyModelAnimationNode, node: OdysseyModelNode) => void,
): void {
  if(!clip.rootNode) return;
  let clips = knownPairs.get(model);
  if(!clips) knownPairs.set(model, clips = new WeakMap());
  let pairs = clips.get(clip.rootNode);
  if(!pairs){
    const found: typeof pairs = [];
    matchClipBones(model, clip, (bone, node) => { found.push(bone, node); });
    clips.set(clip.rootNode, pairs = found);
  }
  for(let i = 0; i < pairs.length; i += 2) visit(pairs[i] as OdysseyModelAnimationNode, pairs[i + 1] as OdysseyModelNode);
}

/**
 * Pair the bones of a clip with the nodes of a model they move, its own clip
 * or one borrowed from a supermodel. Both trees are walked down together from
 * their roots, matching children by node number: a node whose number the clip
 * lacks at that place stays still, along with everything below it, even if a
 * bone of its name is found elsewhere. Nothing above the model's animation
 * root moves.
 */
export function matchClipBones(
  model: OdysseyModel, clip: OdysseyModelAnimation,
  visit: (bone: OdysseyModelAnimationNode, node: OdysseyModelNode) => void,
): void {
  if(!model.rootNode || !clip.rootNode) return;
  const root = animationRootOf(model);
  const walk = (node: OdysseyModelNode, bone: OdysseyModelAnimationNode, moves: boolean): void => {
    moves ||= node === root;
    if(moves) visit(bone, node);
    const bones = bone.children;
    const count = bones.length;
    for(let i = 0; i < node.children.length; i++){
      // From the child's own place on, so siblings that share a number pair up in order.
      for(let j = 0; j < count; j++){
        const match = bones[(i + j) % count];
        if(!isSameBone(node.children[i], match)) continue;
        walk(node.children[i], match, moves);
        break;
      }
    }
  };
  walk(model.rootNode, clip.rootNode, false);
}
