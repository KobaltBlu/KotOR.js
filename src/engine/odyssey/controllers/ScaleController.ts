import { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import { IOdysseyControllerGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerGeneric";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelAnimationManager } from "@engine/odyssey/OdysseyModelAnimationManager";
import { OdysseyController } from "@engine/odyssey/controllers/OdysseyController";

/**
 * ScaleController class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ScaleController.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ScaleController extends OdysseyController {

  type: OdysseyModelControllerType = OdysseyModelControllerType.Scale;

  constructor( controller: IOdysseyControllerGeneric){
    super(controller);
  }

  setFrame(manager: OdysseyModelAnimationManager, anim: OdysseyModelAnimation, data: IOdysseyControllerFrameGeneric){
    if(manager.modelNode && manager.model){
      manager.modelNode.scale.setScalar(this.sampleScale(manager, data, data, 0));
      manager.markNodeTransformDirty();
    }
  }

  animate(manager: OdysseyModelAnimationManager, anim: OdysseyModelAnimation, last: IOdysseyControllerFrameGeneric, next: IOdysseyControllerFrameGeneric, fl: number = 0){
    if(manager.modelNode && manager.model){
      manager.modelNode.scale.setScalar(this.sampleScale(manager, last, next, fl));
      manager.markNodeTransformDirty();
    }
  }

  /** The part's size between two keys. Never quite 0, which would leave a matrix without an inverse. */
  sampleScale(
    manager: OdysseyModelAnimationManager,
    last: IOdysseyControllerFrameGeneric,
    next: IOdysseyControllerFrameGeneric,
    fl: number
  ): number {
    return (OdysseyController.lerp1(last, next, fl) * (manager.model.Scale ?? 1)) || 0.00000001;
  }

}
