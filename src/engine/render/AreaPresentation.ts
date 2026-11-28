import type { Area } from "@engine/module/Area";
import type { IAreaPresentation } from "@engine/interface/module/IAreaPresentation";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { flushWorldMatrices } from "@engine/render/worldMatrix";
import { GameLoop } from "@engine/runtime/GameLoop";

/**
 * Area presentation: camera, frustum and matrix flush at the start of each
 * area frame. The renderer reads `area.renderSettings` (fog, clear colour,
 * lighting) itself each frame, so there is nothing to push.
 */
export class AreaPresentation implements IAreaPresentation {

  beginFrame(area: Area, delta: number): void {
    // Camera before room VIS/frustum so cull uses this frame's chase pose
    // (avoids one-frame neighbor pop-in after load / turns).
    FollowerCamera.update(delta, area);
    // Rebuild viewportFrustum before object isOnScreen (same pose as room cull).
    GameLoop.updateViewportFrustum();
    // Scene matrixWorldAutoUpdate is off — flush dirty roots before isOnScreen.
    flushWorldMatrices();
  }

  applyRenderSettings(_area: Area): void {}
}
