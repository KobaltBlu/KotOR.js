import * as THREE from "three";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { OdysseyModelClass } from "@core/enums/odyssey/OdysseyModelClass";
import { IOdysseyModelLoaderOptions } from "@engine/interface/odyssey/IOdysseyModelLoaderOptions";
import { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import { type OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import { type OdysseyModelNodeDangly } from "@engine/odyssey/OdysseyModelNodeDangly";
import { type OdysseyModelNodeSkin } from "@engine/odyssey/OdysseyModelNodeSkin";
import { type OdysseyModelNodeAABB } from "@engine/odyssey/OdysseyModelNodeAABB";
import { type OdysseyModelNodeSaber } from "@engine/odyssey/OdysseyModelNodeSaber";
import { type OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { OdysseyNodeGeometry } from "@engine/odyssey/OdysseyNodeGeometry";
import type { OdysseyModel3D } from "@engine/render/three/odyssey/OdysseyModel3D";

/**
 * Names of nodes with Position / Orientation / Scale controllers in any clip.
 * Used by mergeStatic so door/placeable panels are not baked into the closed pose.
 */
export function collectMergeExcludeAnimatedNodeNames(
  animations: OdysseyModelAnimation[] | undefined,
): Set<string> {
  const names = new Set<string>();
  if(!animations?.length) return names;
  for(let i = 0; i < animations.length; i++){
    const nodes = animations[i]?.nodes;
    if(!nodes?.length) continue;
    for(let j = 0; j < nodes.length; j++){
      const animNode = nodes[j];
      const controllers = animNode?.controllers;
      if(!controllers || !animNode.name) continue;
      if(
        controllers.has(OdysseyModelControllerType.Position) ||
        controllers.has(OdysseyModelControllerType.Orientation) ||
        controllers.has(OdysseyModelControllerType.Scale)
      ){
        names.add(animNode.name.toLowerCase());
      }
    }
  }
  return names;
}

/**
 * Once a node is merge-excluded, all descendants must stay live too
 * (animated dummy → child mesh with no clip entry of its own).
 */
export function expandMergeExcludeWithDescendants(
  seed: Set<string>,
  root: OdysseyModelNode | undefined,
): Set<string> {
  const names = new Set(seed);
  if(!root) return names;
  const walk = (node: OdysseyModelNode, underExcluded: boolean): void => {
    const name = (node.name || '').toLowerCase();
    const excluded = underExcluded || (!!name && names.has(name));
    if(excluded && name) names.add(name);
    const children = node.children;
    if(!children?.length) return;
    for(let i = 0; i < children.length; i++){
      walk(children[i], excluded);
    }
  };
  walk(root, false);
  return names;
}

/**
 * Give an Odyssey mesh node its MDL geometry view (bounds, triangle tests).
 * The WebGPU renderer draws the node from the same MDL data.
 */
export function buildOdysseyNodeMesh(
  odysseyModel: OdysseyModel3D,
  parentNode: THREE.Object3D,
  odysseyNode: OdysseyModelNodeMesh|OdysseyModelNodeDangly|OdysseyModelNodeSkin|OdysseyModelNodeAABB|OdysseyModelNodeSaber,
  options: IOdysseyModelLoaderOptions
): void {
  const isSaber = (odysseyNode.nodeType & OdysseyModelNodeType.Saber) === OdysseyModelNodeType.Saber;
  const faceLen = (odysseyNode.faceCount | 0) || (odysseyNode.faces?.length | 0);
  if(!faceLen && !(isSaber && odysseyNode.vertices?.length)) return;
  const renders = odysseyNode.flagRender || options.editorMode
    || odysseyModel.modelHeader.classification == OdysseyModelClass.PLACEABLE;
  if(!renders) return;
  const isAabb = (odysseyNode.nodeType & OdysseyModelNodeType.AABB) === OdysseyModelNodeType.AABB;
  if(isAabb && !options.attachMdlAabbMesh) return;
  // Read through `geometry` by Box3.setFromObject and MGHitCheck.
  (parentNode as THREE.Object3D & { geometry?: OdysseyNodeGeometry }).geometry = new OdysseyNodeGeometry(odysseyNode);
}
