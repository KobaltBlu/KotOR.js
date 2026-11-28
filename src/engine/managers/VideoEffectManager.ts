import { VideoEffect } from "@engine/render/VideoEffect";
import { GameState } from "@engine/runtime/GameState";
import type { TwoDAObject } from "@core/resource/TwoDAObject";

/**
 * VideoEffectManager class.
 *
 * EnableVideoEffect / DisableVideoEffect — drives saturation, film noise,
 * K2 clairvoyance/dream, fury, and force-sight framebuffer flags.
 *
 * The renderer reads the active effect and fury level each frame.
 *
 * @file VideoEffectManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class VideoEffectManager {

  static videoEffects: VideoEffect[] = [];
  static videoEffect: VideoEffect;
  static videoEffectId: number = -1;
  /** Debug: run the overbrighten frame buffer pass (off in shipping). */
  static debugVisualizeOverbrighten: boolean = false;

  /** AurEnableForceSight flag (constant). Cubemap/scene path — not a color grade. */
  static forceSightActive: boolean = false;
  /** EffectForceSight refcount so VideoEffect + game effect can coexist. */
  static forceSightEffectCount: number = 0;

  static furyLevel: number = 0;

  static SetVideoEffect(id: number = -1){
    if(VideoEffectManager.videoEffectId == id){ return; }

    VideoEffectManager.videoEffectId = id;
    if(VideoEffectManager.videoEffectId == -1){
      VideoEffectManager.Reset();
      return;
    }

    const vEffect = GameState.VideoEffectManager.videoEffects[id];
    if(!vEffect){
      VideoEffectManager.Reset();
      return;
    }

    VideoEffectManager.videoEffect = vEffect;
    VideoEffectManager.applyK2Extras(vEffect);
  }

  /**
   * AurEnableForceSight / AurDisableForceSight.
   * Cubemap / material path not yet ported — flag retained for callers.
   * Does not drive OdysseyShader color grade (that was non-).
   */
  static SetForceSight(active: boolean){
    if(active){
      VideoEffectManager.forceSightEffectCount++;
    }else{
      VideoEffectManager.forceSightEffectCount = Math.max(0, VideoEffectManager.forceSightEffectCount - 1);
    }
    VideoEffectManager.forceSightActive = VideoEffectManager.forceSightEffectCount > 0
      || !!(VideoEffectManager.videoEffect?.enableForceSight);
  }

  /** Fury level (1-3) of the active video effect, 0 when none: picks fx_fury0N. */
  private static applyK2Extras(effect: VideoEffect){
    VideoEffectManager.furyLevel = effect.enableFury ? Math.max(1, Math.min(3, (effect.furyLevel || 1) | 0)) : 0;
    VideoEffectManager.forceSightActive = VideoEffectManager.forceSightEffectCount > 0
      || !!effect.enableForceSight;
  }

  static Reset(){
    VideoEffectManager.videoEffectId = -1;
    VideoEffectManager.videoEffect = undefined;
    VideoEffectManager.forceSightActive = VideoEffectManager.forceSightEffectCount > 0;
    VideoEffectManager.furyLevel = 0;
  }

  static Init2DA(dataTable: TwoDAObject){
    if(!dataTable){ return; }

    for(let i = 0; i < dataTable.RowCount; i++){
      VideoEffectManager.videoEffects[i] = VideoEffect.From2DA(dataTable.rows[i]);
    }
  }

}
