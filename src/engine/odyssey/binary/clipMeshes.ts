import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import type { OdysseyModelNodeAnimMesh } from "@engine/odyssey/OdysseyModelNodeAnimMesh";

/** The animated meshes a clip's nodes hold, in tree order. */
export function clipMeshes(animation: Pick<OdysseyModelAnimation, 'rootNode'>): OdysseyModelNodeAnimMesh[] {
  const out: OdysseyModelNodeAnimMesh[] = [];
  const visit = (node: OdysseyModelAnimationNode) => {
    if(node.animMesh) out.push(node.animMesh);
    node.children?.forEach(visit);
  };
  if(animation.rootNode) visit(animation.rootNode);
  return out;
}
