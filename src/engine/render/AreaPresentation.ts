import type { Area } from "@engine/module/area/Area";
import type { IAreaPresentation } from "@engine/interface/module/IAreaPresentation";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { flushWorldMatrices, flushWorldRoots } from "@engine/render/worldMatrix";
import { GameLoop } from "@engine/runtime/GameLoop";

/**
 * Area presentation: camera, frustum and matrix flush at the start of each
 * area frame. The renderer reads `area.renderSettings` (fog, clear colour,
 * lighting) itself each frame, so there is nothing to push.
 */
export class AreaPresentation implements IAreaPresentation {

  /**
   * A camera that takes over the view this frame (machinima), placed after
   * the chase camera so room and object culling test the view actually drawn.
   */
  static cameraOverride: ((area: Area) => void) | null = null;

  beginFrame(area: Area, delta: number): void {
    // Camera before room VIS/frustum so cull uses this frame's chase pose
    // (avoids one-frame neighbor pop-in after load / turns).
    FollowerCamera.update(delta, area);
    AreaPresentation.cameraOverride?.(area);
    // Rebuild viewportFrustum before object isOnScreen (same pose as room cull).
    GameLoop.updateViewportFrustum();
    // Scene matrixWorldAutoUpdate is off — flush dirty roots before isOnScreen.
    // A minigame's hit tests read its models' parts directly, so those come too.
    if(area.miniGame) flushWorldMatrices();
    else flushWorldRoots(true);
  }

  applyRenderSettings(_area: Area): void {}
}
