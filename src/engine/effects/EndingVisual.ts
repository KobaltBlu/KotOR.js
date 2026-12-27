import type { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";

/** How long a model stays once its last animation is over. */
const LINGER_SECONDS = 3;

/**
 * The models of a visual effect that has ended. Those with a "cessation"
 * animation play it once and stay a little longer; the others keep on as they
 * were until the last of these is done.
 *
 * @file EndingVisual.ts
 */
export class EndingVisual {
  private constructor(private models: { model: GpuOdysseyModel; left?: number }[]){}

  /** Undefined when no model has an ending to play. */
  static start(models: GpuOdysseyModel[]): EndingVisual | undefined {
    const ending = models.map((model) => {
      const clip = model.playAnimation('cessation');
      return { model, left: clip ? clip.length + LINGER_SECONDS : undefined };
    });
    return ending.some(({ left }) => left !== undefined) ? new EndingVisual(ending) : undefined;
  }

  /** False once everything is gone. */
  update(delta: number): boolean {
    this.models = this.models.filter((entry) => {
      if(entry.left !== undefined) entry.left -= delta;
      if(entry.left === undefined || entry.left > 0){
        entry.model.update(delta);
        return true;
      }
      entry.model.dispose();
      return false;
    });
    if(this.models.some(({ left }) => left !== undefined)) return true;
    this.dispose();
    return false;
  }

  dispose(){
    for(const { model } of this.models) model.dispose();
    this.models = [];
  }
}
