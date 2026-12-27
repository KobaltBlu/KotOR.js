import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { SSFType } from "@core/enums/resource/SSFType";
import type { GameEffect } from "@engine/effects/GameEffect";
import { frameBufferEffectsEnabled } from "@engine/render/shaders/pass/FrameBufferEffectGates";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";

/** visualeffects.2da: the creature drawn as a screen distortion (frame buffer effects on). */
export const VFX_DUR_DISTORTION = 8000;
/** visualeffects.2da: the shell flash and sound when stealth ends. */
export const VFX_DUR_CLOAK_REMOVAL = 8001;
/** visualeffects.2da: the bumped-out stealth shell (frame buffer effects off). */
export const VFX_DUR_STEALTH_FIELD = 8002;

/** The visual a stealthed creature wears. */
export function stealthFieldVisual(frameBufferFX: boolean): number {
  return frameBufferFX ? VFX_DUR_DISTORTION : VFX_DUR_STEALTH_FIELD;
}

/**
 * What a creature shows while it goes in and out of stealth: the stealth
 * sound and a distortion (or shell) on the way in, the cloak-off flash on the
 * way out. KotOR also plays the activate-item animation either way.
 *
 * The visuals belong to the creature's presentation, not its effect list, so
 * scripts don't see them and saves don't keep them.
 *
 * @file CreatureStealthVisuals.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CreatureStealthVisuals {
  /** Whether the stealth visuals are on. */
  state = false;
  private field: GameEffect | undefined;
  private readonly playing: GameEffect[] = [];

  constructor(private readonly host: Creature) {}

  /**
   * Show the creature entering (`on`) or leaving stealth. `quiet` skips the
   * animation (a creature restored already stealthed).
   */
  setState(on: boolean, quiet = false){
    if(on === this.state) return;
    this.state = on;
    if(on){
      this.host.playSoundSet(SSFType.STEALTH);
      this.field = this.play(stealthFieldVisual(frameBufferEffectsEnabled(GameState.iniConfig)), GameEffectDurationType.PERMANENT);
    }else{
      this.stop(this.field);
      this.field = undefined;
      this.play(VFX_DUR_CLOAK_REMOVAL, GameEffectDurationType.INSTANT);
    }
    if(GameState.GameKey === 'TSL'){
      this.puppet()?.stealthVisuals.setState(on, quiet);
    }else if(!quiet){
      this.playActivateAnimation();
    }
  }

  /** The Frame Buffer Effects option changed: wear the other visual, without the sound or animation. */
  refreshField(){
    if(!this.field) return;
    this.stop(this.field);
    this.field = this.play(stealthFieldVisual(frameBufferEffectsEnabled(GameState.iniConfig)), GameEffectDurationType.PERMANENT);
  }

  /** The puppet at this creature's side (Bao-Dur's remote) hides along with it. */
  private puppet(): Creature | undefined {
    const id = this.host.assignedPuppetId ?? -1;
    return id >= 0 ? GameState.PartyManager.GetLivePuppetObject(id) : undefined;
  }

  /** KotOR's one-shot activate-item animation; walking and running carry on instead. */
  private playActivateAnimation(){
    const current = this.host.animationState?.index;
    if(
      current === ModuleCreatureAnimState.WALKING ||
      current === ModuleCreatureAnimState.RUNNING ||
      current === ModuleCreatureAnimState.WALKING_BACK
    ) return;
    this.host.setAnimationState(ModuleCreatureAnimState.ACTIVATE_ITEM2);
  }

  update(delta: number){
    for(let i = this.playing.length - 1; i >= 0; i--){
      const effect = this.playing[i];
      if(effect.discardAfterApply){
        this.playing.splice(i, 1);
        continue;
      }
      effect.update(delta);
    }
  }

  /** Drop every visual (the creature is going away). */
  dispose(){
    for(const effect of this.playing.splice(0)) effect.onRemove();
    this.field = undefined;
    this.state = false;
  }

  private play(row: number, durationType: GameEffectDurationType): GameEffect | undefined {
    const factory = GameState.GameEffectFactory;
    if(!factory?.EffectVisualEffect) return undefined;
    const effect = new factory.EffectVisualEffect();
    effect.setCreator(this.host);
    effect.setInt(0, row);
    effect.setDurationType(durationType);
    effect.initialize();
    effect.setAttachedObject(this.host);
    effect.loadModel();
    effect.onApply();
    if(!effect.discardAfterApply) this.playing.push(effect);
    return effect;
  }

  private stop(effect: GameEffect | undefined){
    if(!effect) return;
    const index = this.playing.indexOf(effect);
    if(index >= 0) this.playing.splice(index, 1);
    effect.onRemove();
  }
}
