
import { Camera } from "@gpu/scene/Camera";
import { Quaternion, Vector3 } from "@math";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { GameState } from "@engine/runtime/GameState";
import { TwoDAManager } from "@core/managers/TwoDAManager";

interface RumbleSample {
  magnitude: number;
  time: number;
  timeMax: number;
}

/**
 * CameraShakeManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CameraShakeManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CameraShakeManager {
  static position: Vector3 = new Vector3(0, 0, 0);
  static quaternion: Quaternion =  new Quaternion(0, 0, 0, 1);
  static active: boolean = false;
  static cache: any = {
    position: new Vector3(0, 0, 0),
    quaternion: new Quaternion(0, 0, 0, 1),
  };
  /** The camera the cached pose came from; afterRender restores that one, even if another took over since. */
  static cacheCamera: Camera | null = null;
  static lsamples: RumbleSample[] = [];
  static rsamples: RumbleSample[] = [];
  static time: number = 0;

  /**
   * No-op. Pre-shake pose is cached in update after FollowerCamera has run.
   * Caching at frame-start (old beforeRender hook) restored a stale position
   * in afterRender and undid the follower camera every frame.
   */
  static beforeRender() {};

  static playRumblePattern(idx = 0) {
    CameraShakeManager.lsamples = [];
    CameraShakeManager.rsamples = [];
    CameraShakeManager.time = 0;
    let rumble = TwoDAManager.datatables.get('rumble').rows[idx];
    if(rumble){
      let lsamples = parseInt(rumble.lsamples);
      let rsamples = parseInt(rumble.rsamples);

      for(let i = 0; i < lsamples; i++){
        const time = parseFloat(rumble['ltime'+(i+1)]);

        CameraShakeManager.lsamples.push({
          magnitude: parseFloat(rumble['lmagnitude'+(i+1)]),
          time: time,
          timeMax: time
        })
      }

      for(let i = 0; i < rsamples; i++){
        const time = parseFloat(rumble['rtime'+(i+1)]);

        CameraShakeManager.rsamples.push({
          magnitude: parseFloat(rumble['rmagnitude'+(i+1)]),
          time: time,
          timeMax: time
        })
      }

      CameraShakeManager.active = (lsamples > 0 || rsamples > 0);
    }
  }

  static stopRumblePattern(idx: number){
    CameraShakeManager.lsamples = [];
    CameraShakeManager.rsamples = [];
    CameraShakeManager.time = 0;
    CameraShakeManager.active = false;
  }

  static update(delta: number = 0, camera: Camera) {
    if(
      GameState.Mode == EngineMode.INGAME ||
      GameState.Mode == EngineMode.DIALOG ||
      GameState.Mode == EngineMode.MINIGAME ||
      GameState.Mode == EngineMode.FREELOOK
    ){
      if(!GameState.currentCamera) return;

      // Cache post-FollowerCamera pose before rumble so afterRender only undoes shake
      CameraShakeManager.cache.position.copy(GameState.currentCamera.position);
      CameraShakeManager.cacheCamera = GameState.currentCamera;
      CameraShakeManager.position.set(0, 0, 0);

      // Process left samples (X-axis shake)
      for(let i = CameraShakeManager.lsamples.length - 1; i >= 0; i--){
        const sample = CameraShakeManager.lsamples[i];
        if(!sample){ continue; }
        if(sample.time <= 0){ continue; }

        // Clamp power to prevent negative values
        const lPower = Math.max(0, sample.time / sample.timeMax);

        CameraShakeManager.position.x += (((Math.random() * 2 - 1) * sample.magnitude) * lPower) * .1;
        sample.time -= delta * 2;
      }


      // Process right samples (Y-axis shake)
      for(let i = CameraShakeManager.rsamples.length - 1; i >= 0; i--){
        const sample = CameraShakeManager.rsamples[i];
        if(!sample){ continue; }
        if(sample.time <= 0){ continue; }

        // Clamp power to prevent negative values
        const rPower = Math.max(0, sample.time / sample.timeMax);

        CameraShakeManager.position.y += (((Math.random() * 2 - 1) * sample.magnitude) * rPower) * .1;
        sample.time -= delta * 2;
      }

      let lLeft = CameraShakeManager.lsamples.length;
      let rRight = CameraShakeManager.rsamples.length;
      while(lLeft--){
        let sample = CameraShakeManager.lsamples[lLeft];
        if(!sample){ continue; }
        if(sample.time > 0){ continue; }
        CameraShakeManager.lsamples.splice(lLeft, 1);
      }

      while(rRight--){
        let sample = CameraShakeManager.rsamples[rRight];
        if(!sample){ continue; }
        if(sample.time > 0){ continue; }
        CameraShakeManager.rsamples.splice(rRight, 1);
      }

      CameraShakeManager.position.applyQuaternion(GameState.currentCamera.quaternion);
      GameState.currentCamera.position.add(CameraShakeManager.position);

      CameraShakeManager.active = (CameraShakeManager.lsamples.length > 0 || CameraShakeManager.rsamples.length > 0);
    }
  }

  static afterRender() {
    if(
      GameState.Mode == EngineMode.INGAME ||
      GameState.Mode == EngineMode.DIALOG ||
      GameState.Mode == EngineMode.MINIGAME ||
      GameState.Mode == EngineMode.FREELOOK
    ){
      const camera = CameraShakeManager.cacheCamera;
      if(!camera) return;
      camera.position.copy(CameraShakeManager.cache.position);
      CameraShakeManager.cacheCamera = null;
    }
  }
}
