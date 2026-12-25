import { Vector3 } from "@math";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelAnimationManager } from "@engine/odyssey/OdysseyModelAnimationManager";
import { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import { IOdysseyControllerGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerGeneric";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyController } from "@engine/odyssey/controllers/OdysseyController";
import { sampleKeyPair } from "@engine/odyssey/binary/sampleBezierKeys";

/**
 * PositionController class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file PositionController.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class PositionController extends OdysseyController {

  type: OdysseyModelControllerType = OdysseyModelControllerType.Position;

  constructor( controller: IOdysseyControllerGeneric){
    super(controller);
  }

  setFrame(manager: OdysseyModelAnimationManager, anim: OdysseyModelAnimation, data: IOdysseyControllerFrameGeneric){
    this.samplePositionFrame(manager, anim, data, manager.modelNode.position as Vector3);
    manager.markNodeTransformDirty();
  }

  animate(manager: OdysseyModelAnimationManager, anim: OdysseyModelAnimation, last: IOdysseyControllerFrameGeneric, next: IOdysseyControllerFrameGeneric, fl: number = 0){
    this.samplePosition(manager, anim, last, next, fl, manager.modelNode.position as Vector3);
    manager.markNodeTransformDirty();
  }

  /**
   * Position between two keys into `out` (does not mutate modelNode): the
   * keyed offset, sized for the body playing the clip, from the part's rest
   * position.
   */
  samplePosition(
    manager: OdysseyModelAnimationManager,
    _anim: OdysseyModelAnimation,
    last: IOdysseyControllerFrameGeneric,
    next: IOdysseyControllerFrameGeneric,
    fl: number,
    out: Vector3
  ): void {
    sampleKeyPair(last, next, fl, manager._vec3);
    this.fromRest(manager, manager._vec3, out);
  }

  /** Single-key position into `out`. */
  samplePositionFrame(
    manager: OdysseyModelAnimationManager,
    _anim: OdysseyModelAnimation,
    data: IOdysseyControllerFrameGeneric,
    out: Vector3
  ): void {
    this.fromRest(manager, data, out);
  }

  private fromRest(manager: OdysseyModelAnimationManager, offset: { x: number; y: number; z: number }, out: Vector3): void {
    const node = manager.modelNode;
    const helpers = node.controllerHelpers;
    if(helpers.hasPosition === undefined){
      helpers.position = node.controllers.get(OdysseyModelControllerType.Position);
      helpers.hasPosition = helpers.position !== undefined;
    }
    const rest = helpers.hasPosition ? helpers.position.data[0] : undefined;
    const scale = manager.positionScale ?? 1;
    out.x = (rest?.x || 0) + offset.x * scale;
    out.y = (rest?.y || 0) + offset.y * scale;
    out.z = (rest?.z || 0) + offset.z * scale;
  }

}
