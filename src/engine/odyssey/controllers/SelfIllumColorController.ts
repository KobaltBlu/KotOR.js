import { Vector3 } from "@math";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelAnimationManager } from "@engine/odyssey/OdysseyModelAnimationManager";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import { IOdysseyControllerGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerGeneric";
import { OdysseyController } from "@engine/odyssey/controllers/OdysseyController";

/**
 * SelfIllumColorController class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file SelfIllumColorController.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class SelfIllumColorController extends OdysseyController {

  type: OdysseyModelControllerType = OdysseyModelControllerType.SelfIllumColor;

  private static _rgb = new Vector3();

  constructor( controller: IOdysseyControllerGeneric){
    super(controller);
  }

  setFrame(manager: OdysseyModelAnimationManager, anim: OdysseyModelAnimation, data: IOdysseyControllerFrameGeneric){
    if(manager.modelNode.animatedMaterial){
      manager.modelNode.animatedMaterial.setSelfIllumColor(data.x, data.y, data.z);
    }
  }

  animate(manager: OdysseyModelAnimationManager, anim: OdysseyModelAnimation, last: IOdysseyControllerFrameGeneric, next: IOdysseyControllerFrameGeneric, fl: number = 0){
    if(manager.modelNode.animatedMaterial){
      const rgb = OdysseyController.sampleVec3(last, next, fl, SelfIllumColorController._rgb);
      manager.modelNode.animatedMaterial.setSelfIllumColor(rgb.x, rgb.y, rgb.z);
    }
  }

}
