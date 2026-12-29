import { Quaternion, Vector3 } from "@math";
import { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNodeAnimMesh } from "@engine/odyssey/OdysseyModelNodeAnimMesh";

/**
 * OdysseyModelAnimationNode class.
 * 
 * The OdysseyModelAnimationNode holds the values for an animation node
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file OdysseyModelAnimationNode.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class OdysseyModelAnimationNode extends OdysseyModelNode {
  children: OdysseyModelAnimationNode[] = [];
  animation: OdysseyModelAnimation;
  sourceNodeUUID: string;
  /** The mesh samples this clip plays, when the node is an animated mesh. */
  animMesh?: OdysseyModelNodeAnimMesh;

  constructor(animation?: OdysseyModelAnimation){
    super(undefined);
    this.animation = animation;
    this.isAnimationControllerNode = true;
    this.position = new Vector3();
    this.quaternion = new Quaternion();
    this.controllers = new Map();
    this.children = [];
    this.name = '';
  }

  readBinary(odysseyModel: OdysseyModel){
    super.readBinary(odysseyModel);
  }

}
