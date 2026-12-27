import { VideoEffect } from "@engine/render/VideoEffect";
import { GameState } from "@engine/runtime/GameState";
import type { TwoDAObject } from "@core/resource/TwoDAObject";
import type { Creature } from "@engine/module/creature/Creature";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { MotionBlurController } from "@engine/render/MotionBlurController";
import { furyVideoEffect } from "@engine/effects/EffectFury";

/** videoeffects.2da row of the Force Sight view. */
const FORCE_SIGHT_ROW = 4;
/** The rows the leader's powers turn on, and so also turn off. */
const POWER_ROWS: readonly number[] = [FORCE_SIGHT_ROW, 7, 8, 9];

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
  /** A script switched the current effect on, and none has switched it off since. */
  static setByScript: boolean = false;
  /** Debug: run the overbrighten frame buffer pass (off in shipping). */
  static debugVisualizeOverbrighten: boolean = false;

  /** The scene draws desaturated and creatures glow by alignment. */
  static forceSightActive: boolean = false;

  static furyLevel: number = 0;
  /** The leader's Fury holds its view on: its pattern starts over every frame and never moves. */
  static furyHeld: boolean = false;

  static SetVideoEffect(id: number = -1){
    VideoEffectManager.furyHeld = false;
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
   * TSL: the leader's powers hold their view on. Every frame, Force Sight on
   * the leader turns on its view; without it, speed blur turns any view off,
   * and Fury turns on the view of its level. With neither, only the views the
   * two powers use go off, so one from a script or free look stays. The rest
   * of the party's effects don't count, and a conversation puts these views
   * off whatever the leader has.
   */
  static UpdateForLeader(leader: Pick<Creature, 'effects'> | undefined, inConversation: boolean){
    const powerView = POWER_ROWS.includes(VideoEffectManager.videoEffectId);
    if(inConversation){
      if(powerView){ VideoEffectManager.SetVideoEffect(-1); }
      return;
    }
    if(!leader){ return; }

    const effects = leader.effects ?? [];
    if(effects.some((effect) => effect.type == GameEffectType.EffectForceSight)){
      VideoEffectManager.SetVideoEffect(FORCE_SIGHT_ROW);
      return;
    }
    if(MotionBlurController.speedBlurEnabled){
      VideoEffectManager.SetVideoEffect(-1);
      return;
    }
    const fury = furyVideoEffect(effects);
    if(fury >= 0){
      VideoEffectManager.SetVideoEffect(fury);
      VideoEffectManager.furyHeld = true;
    }else if(powerView){
      VideoEffectManager.SetVideoEffect(-1);
    }
  }

  /** Fury level (1-3) of the active video effect, 0 when none: picks fx_fury0N. */
  private static applyK2Extras(effect: VideoEffect){
    VideoEffectManager.furyLevel = effect.enableFury ? Math.max(1, Math.min(3, (effect.furyLevel || 1) | 0)) : 0;
    VideoEffectManager.forceSightActive = !!effect.enableForceSight;
  }

  static Reset(){
    VideoEffectManager.videoEffectId = -1;
    VideoEffectManager.videoEffect = undefined;
    VideoEffectManager.forceSightActive = false;
    VideoEffectManager.furyLevel = 0;
    VideoEffectManager.furyHeld = false;
  }

  static Init2DA(dataTable: TwoDAObject){
    if(!dataTable){ return; }

    for(let i = 0; i < dataTable.RowCount; i++){
      VideoEffectManager.videoEffects[i] = VideoEffect.From2DA(dataTable.rows[i]);
    }
  }

}
