import type { GameObject } from "@engine/module/game-object/GameObject";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";

const FLASH_SECONDS = 0.25;

/**
 * An enemy picked as the new target during a fight turns red for a moment.
 */
export class TargetFlash {

  static #flashing = new Map<GpuOdysseyModel, number>();

  static start(object: GameObject): void {
    const model = object.model;
    if(!(model instanceof GpuOdysseyModel)) return;
    model.setRedHighlight(true);
    this.#flashing.set(model, FLASH_SECONDS);
  }

  static update(delta: number): void {
    for(const [model, left] of this.#flashing){
      if(left > delta){
        this.#flashing.set(model, left - delta);
      }else{
        this.#flashing.delete(model);
        model.setRedHighlight(false);
      }
    }
  }

  static clear(): void {
    this.#flashing.clear();
  }

}
