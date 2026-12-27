import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelAnimationManager } from "@engine/odyssey/OdysseyModelAnimationManager";
import { Quaternion, Vector3 } from "@math";
import { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import { IOdysseyControllerGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerGeneric";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { sampleKeyPair } from "@engine/odyssey/binary/sampleBezierKeys";

/**
 * OdysseyController class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file OdysseyController.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class OdysseyController {

  type: OdysseyModelControllerType = OdysseyModelControllerType.INVALID;
  supermodelLink: number = -1;
  private _uuid?: string;

  /** Made when first asked for: a creature's animations hold tens of thousands of controllers. */
  get uuid(): string {
    return this._uuid ??= crypto.randomUUID();
  }

  set uuid(value: string) {
    this._uuid = value;
  }

  vec3;
  quaternion;
  frameCount: number;
  data: IOdysseyControllerFrameGeneric[] = [];

  constructor( controller: IOdysseyControllerGeneric ){
    Object.assign(this, controller);
    this.supermodelLink = controller.supermodelLink;
    this.vec3 = new Vector3(0, 0, 0);
    this.quaternion = new Quaternion(0, 0, 0, 1);
  }

  /** Interpolate single-float keyframes (`value` only). */
  static lerp1(last: IOdysseyControllerFrameGeneric, next: IOdysseyControllerFrameGeneric, fl: number): number {
    return (next.value - last.value) * fl + last.value;
  }

  /** Sample RGB between two controller frames (a curve when the keys are curved). */
  static sampleVec3(
    last: IOdysseyControllerFrameGeneric,
    next: IOdysseyControllerFrameGeneric,
    fl: number,
    out: Vector3
  ): Vector3 {
    return sampleKeyPair(last, next, fl, out);
  }

  setFrame(manager: OdysseyModelAnimationManager, anim: OdysseyModelAnimation, data: IOdysseyControllerFrameGeneric){
    
  }

  animate(manager: OdysseyModelAnimationManager, anim: OdysseyModelAnimation, last: IOdysseyControllerFrameGeneric, next: IOdysseyControllerFrameGeneric, fl: number = 0){
    
  }

  update(){

  }

}
