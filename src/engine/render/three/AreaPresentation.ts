import * as THREE from "three";
import type { Area } from "@engine/module/Area";
import type { IAreaPresentation } from "@engine/interface/module/IAreaPresentation";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { flushWorldMatrices } from "@engine/render/worldMatrix";
import { GameLoop } from "@engine/runtime/GameLoop";
import { GameState } from "@engine/runtime/GameState";

/**
 * three.js presentation for areas: camera/frustum/matrix flush at the start
 * of each area frame, and AreaRenderSettings → scene fog and clear color.
 */
export class ThreeAreaPresentation implements IAreaPresentation {
  private fog?: THREE.Fog;

  beginFrame(area: Area, delta: number): void {
    // Camera before room VIS/frustum so cull uses this frame's chase pose
    // (avoids one-frame neighbor pop-in after load / turns).
    FollowerCamera.update(delta, area);
    // Rebuild viewportFrustum before object isOnScreen (same pose as room cull).
    GameLoop.updateViewportFrustum();
    // Scene matrixWorldAutoUpdate is off — flush dirty roots before isOnScreen.
    flushWorldMatrices();
  }

  applyRenderSettings(area: Area): void {
    const settings = area.renderSettings;
    const scene = GameState.scene;
    const fog = settings.fog;
    if(fog.enabled){
      if(!this.fog){
        this.fog = new THREE.Fog(0, fog.near, fog.far);
      }
      this.fog.color.setRGB(fog.color.r, fog.color.g, fog.color.b);
      this.fog.near = fog.near;
      this.fog.far = fog.far;
      if(scene) scene.fog = this.fog;
    }else if(scene){
      scene.fog = null;
    }

  }
}
