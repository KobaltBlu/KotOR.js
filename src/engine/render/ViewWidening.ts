import { MathUtils } from "@math";
import { FollowerCamera } from "@engine/render/FollowerCamera";

const WIDE_ANGLE = 135;
const WIDEN_SECONDS = 0.75;
const RETURN_SECONDS = 4;

/**
 * The rush of Knight Speed and Master Speed: the view opens wide in under a
 * second, then eases back to what it was.
 *
 * @file ViewWidening.ts
 */
export class ViewWidening {
  /** How long the whole of it takes, in milliseconds. */
  static readonly LENGTH_MS = (WIDEN_SECONDS + RETURN_SECONDS) * 1000;

  private static owner: object | undefined;
  private static normal = 0;
  private static shown = 0;
  private static elapsed = 0;

  static start(owner: object){
    ViewWidening.stop();
    ViewWidening.owner = owner;
    ViewWidening.normal = ViewWidening.shown = FollowerCamera.fov;
    ViewWidening.elapsed = 0;
  }

  static update(owner: object, delta: number){
    if(ViewWidening.owner !== owner) return;
    ViewWidening.elapsed += delta;
    const back = ViewWidening.elapsed - WIDEN_SECONDS;
    if(back >= RETURN_SECONDS){
      ViewWidening.stop();
      return;
    }
    ViewWidening.shown = back < 0
      ? MathUtils.lerp(ViewWidening.normal, WIDE_ANGLE, ViewWidening.elapsed / WIDEN_SECONDS)
      : MathUtils.lerp(WIDE_ANGLE, ViewWidening.normal, back / RETURN_SECONDS);
    FollowerCamera.setCameraFOV(ViewWidening.shown);
  }

  /** Back to normal at once, unless something else has set the view since. */
  static stop(owner?: object){
    if(!ViewWidening.owner || (owner && owner !== ViewWidening.owner)) return;
    ViewWidening.owner = undefined;
    if(FollowerCamera.fov === ViewWidening.shown) FollowerCamera.setCameraFOV(ViewWidening.normal);
  }
}
