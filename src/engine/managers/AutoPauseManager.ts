import { GameState } from "@engine/runtime/GameState";
import { getClientCombatMode } from "@engine/combat/combatEngagement";
import type { INIConfig } from "@engine/runtime/INIConfig";
import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { EngineState } from "@engine/enums/engine/EngineState";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { SoundMode } from "@core/enums/audio/SoundMode";
import { GameEngineType } from "@core/enums/engine/GameEngineType";

const DOOR_WINDOW_SECONDS = 5;
const DOOR_PAUSE_DELAY_SECONDS = 1;

/**
 * AutoPauseManager class.
 *
 * client auto-pause + manual combat-pause (SetPausedByCombat reason 4).
 * Pause banner text is applied by syncPauseOverlay → InGamePause.setPauseReason.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file AutoPauseManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class AutoPauseManager {

  static INIConfig: INIConfig;

  static AutoPauseEnabled = {
    Generic: true,
    CombatRoundEnd: false,
    EnemySighted: false,
    MineSighted: false,
    PartyMemberKilled: false,
    ActionMenuUsed: false,
    NewTargetSelected: false,
  }

  static AutoPaused: boolean = false;
  static CurrentReason: AutoPauseState = AutoPauseState.Generic;
  static partyKilledCooldownUntil: number = 0;
  static enemySightedLatchUntil: number = 0;
  /** Last reason passed to SetPauseReason (pause-reason sync). */
  static #lastPauseReasonApplied: AutoPauseState | number = -1;

  static onPauseStateChange: Function;

  /** Seconds left in which an auto-pause waits, so a door's room comes into view first. */
  static #doorWindow = 0;
  static #pendingDelay = 0;
  static #pendingReason: AutoPauseState | undefined;

  static Init(){
    this.AutoPauseEnabled.Generic = true;
    this.AutoPauseEnabled.CombatRoundEnd = this.INIConfig.getProperty('Autopause Options.End Of Combat Round') == 1
    this.AutoPauseEnabled.EnemySighted = this.INIConfig.getProperty('Autopause Options.Enemy Sighted') == 1
    this.AutoPauseEnabled.MineSighted = this.INIConfig.getProperty('Autopause Options.Mine Sighted') == 1
    this.AutoPauseEnabled.PartyMemberKilled = this.INIConfig.getProperty('Autopause Options.Party Killed') == 1
    this.AutoPauseEnabled.ActionMenuUsed = this.INIConfig.getProperty('Autopause Options.Action Menu') == 1
    this.AutoPauseEnabled.NewTargetSelected = this.INIConfig.getProperty('Autopause Options.New Target Selected') == 1

    this.AutoPaused = false;
    this.CurrentReason = AutoPauseState.Generic;
    this.partyKilledCooldownUntil = 0;
    this.enemySightedLatchUntil = 0;
    this.#lastPauseReasonApplied = -1;
    this.ClearPendingPause();
  }

  /** The player opens a door, picks its lock or bashes it: auto-pauses hold off for a moment. */
  static NoteDoorUsed(){
    if(this.#pendingReason === undefined) this.#doorWindow = DOOR_WINDOW_SECONDS;
  }

  static isPausePending(): boolean {
    return this.#pendingReason !== undefined;
  }

  static ClearPendingPause(){
    this.#doorWindow = 0;
    this.#pendingDelay = 0;
    this.#pendingReason = undefined;
  }

  /** Each frame in play: pause once a held auto-pause has waited long enough, unless a fight has begun. */
  static UpdatePendingPause(delta: number){
    if(this.#pendingReason === undefined){
      this.#doorWindow = Math.max(0, this.#doorWindow - delta);
      return;
    }
    this.#pendingDelay -= delta;
    if(this.#pendingDelay > 0) return;
    // The second game always gives an enemy as the reason here.
    const reason = GameState.GameKey === GameEngineType.TSL ? AutoPauseState.EnemySighted : this.#pendingReason;
    this.ClearPendingPause();
    if(GameState.State != EngineState.PAUSED && !getClientCombatMode()) this.autoPause(reason);
  }

  /**
   * Sync pause overlay: set pause reason text then show/hide the pause panel.
   */
  static syncPauseOverlay(options?: { requireInGameOverlay?: boolean }){
    const pause = GameState.MenuManager?.InGamePause;
    if(!pause){
      return;
    }

    const reason = this.CurrentReason;
    let shouldShow =
      GameState.State === EngineState.PAUSED &&
      !GameState.timeStopActive &&
      this.ShowsPauseOverlay(reason);

    if(
      shouldShow &&
      options?.requireInGameOverlay &&
      !GameState.MenuManager.InGameOverlay?.isVisible?.()
    ){
      shouldShow = false;
    }

    if(shouldShow){
      const visible = pause.isVisible();
      if(!visible || reason !== this.#lastPauseReasonApplied){
        pause.setPauseReason(reason);
        this.#lastPauseReasonApplied = reason;
      }
      if(!visible){
        pause.show();
      }
    }else{
      if(pause.isVisible()){
        pause.hide();
      }
      this.#lastPauseReasonApplied = -1;
    }
  }

  /**
   * reasons that open the pause / pause_p panel via SetPaused.
   * Generic (0) does not enter that switch in.
   */
  static ShowsPauseOverlay(reason: AutoPauseState | number): boolean {
    switch(reason as number){
      case AutoPauseState.EnemySighted:
      case AutoPauseState.Manual:
      case AutoPauseState.CombatRoundEnd:
      case AutoPauseState.ActionMenuUsed:
      case AutoPauseState.NewTargetSelected:
      case AutoPauseState.PartyMemberKilled:
      case AutoPauseState.ActionAddedToQueue:
      case AutoPauseState.MineSighted:
        return true;
      default:
        return false;
    }
  }

  /**
   * OnPauseButtonPressed / pause key: toggle SetPausedByCombat(..., 4),
   * then clear auto-pause if set.
   */
  static ToggleManualPause(){
    const wasPaused = GameState.State == EngineState.PAUSED;
    this.SetPausedByCombat(!wasPaused, AutoPauseState.Manual);
    if(this.AutoPaused){
      this.AutoPaused = false;
      if(GameState.State == EngineState.RUNNING){
        this.CurrentReason = AutoPauseState.Generic;
      }
    }
  }

  /**
   * SetPausedByCombat — manual/combat pause with a reason byte (default 4).
   * Does not set the auto-pause bit.
   */
  static SetPausedByCombat(paused: boolean, reason: AutoPauseState = AutoPauseState.Manual){
    if(paused){
      if(GameState.State == EngineState.PAUSED) return;
      this.CurrentReason = reason;
      GameState.State = EngineState.PAUSED;
      // SetPausedByCombat(1) → SetSoundMode(2) — SFX pause, music stays.
      // TSL keeps the sounds of the world going behind an open container.
      if(reason !== AutoPauseState.Container || GameState.GameKey !== GameEngineType.TSL){
        AudioEngine.SetSoundMode(SoundMode.PAUSE, 0);
      }
      if(typeof this.onPauseStateChange === 'function'){
        this.onPauseStateChange(reason);
      }
    }else{
      this.Unpause();
    }
  }

  static SignalAutoPauseEvent(type: AutoPauseState){
    if(!this.GetAutoPauseTypeEnabled(type)) return false;
    if(GameState.State == EngineState.PAUSED) return false;
    if(type != AutoPauseState.Generic && GameState.Mode != EngineMode.INGAME && GameState.Mode != EngineMode.FREELOOK) return false;

    // DoPassiveSelection: Enemy/Mine Sighted auto-pause only when client combat_mode == 0
    if(type == AutoPauseState.EnemySighted || type == AutoPauseState.MineSighted){
      if(getClientCombatMode()){
        return false;
      }
    }
    if(type == AutoPauseState.NewTargetSelected && !getClientCombatMode()) return false;

    if(
      type == AutoPauseState.EnemySighted &&
      Date.now() < this.enemySightedLatchUntil
    ){
      return false;
    }
    if(type == AutoPauseState.PartyMemberKilled){
      const now = Date.now();
      if(now < this.partyKilledCooldownUntil) return false;
      this.partyKilledCooldownUntil = now + 2000;
    }

    if(type == AutoPauseState.EnemySighted){
      this.enemySightedLatchUntil = Date.now() + 10000;
    }
    if(type != AutoPauseState.Generic && this.#doorWindow > 0){
      this.#doorWindow = 0;
      this.#pendingDelay = DOOR_PAUSE_DELAY_SECONDS;
      this.#pendingReason = type;
      return true;
    }
    this.autoPause(type);
    return true;
  }

  private static autoPause(type: AutoPauseState){
    this.AutoPaused = true;
    this.CurrentReason = type;
    GameState.State = EngineState.PAUSED;
    // SetPausedByCombat(1) → SetSoundMode(2) — SFX pause, music stays (GetPauseable).
    AudioEngine.SetSoundMode(SoundMode.PAUSE, 0);

    if(typeof this.onPauseStateChange === 'function'){
      this.onPauseStateChange(type);
    }
  }

  /** The next enemy in view pauses again. */
  static ClearEnemySighted(){
    this.enemySightedLatchUntil = 0;
  }

  /** enemy-sighted latch stays armed while the hostile remains visible. */
  static RefreshEnemySightedLatch(){
    if(this.enemySightedLatchUntil > 0){
      this.enemySightedLatchUntil = Date.now() + 10000;
    }
  }

  static Unpause(){
    this.AutoPaused = false;
    this.CurrentReason = AutoPauseState.Generic;
    this.#lastPauseReasonApplied = -1;
    GameState.State = EngineState.RUNNING;
    // SetPausedByCombat(0) → SetSoundMode(0)
    if(AudioEngine.GetSoundMode() === SoundMode.PAUSE){
      AudioEngine.SetSoundMode(SoundMode.POP, 0);
    }
  }

  static GetAutoPauseTypeEnabled(type: AutoPauseState){
    if(type == AutoPauseState.Generic) return true;
    // Manual combat pause is always allowed (not an Autopause Options bit).
    if(type == AutoPauseState.Manual) return true;

    switch(type){
      case AutoPauseState.CombatRoundEnd:
        return this.AutoPauseEnabled.CombatRoundEnd;
      case AutoPauseState.EnemySighted:
        return this.AutoPauseEnabled.EnemySighted;
      case AutoPauseState.MineSighted:
        return this.AutoPauseEnabled.MineSighted;
      case AutoPauseState.PartyMemberKilled:
        return this.AutoPauseEnabled.PartyMemberKilled;
      case AutoPauseState.ActionMenuUsed:
        return this.AutoPauseEnabled.ActionMenuUsed;
      case AutoPauseState.NewTargetSelected:
        return this.AutoPauseEnabled.NewTargetSelected;
    }
    return false;
  }

  static SetAutoPauseTypeEnabled(type: AutoPauseState, value: boolean){
    switch(type){
      case AutoPauseState.CombatRoundEnd:
        this.AutoPauseEnabled.CombatRoundEnd = value;
      break;
      case AutoPauseState.EnemySighted:
        this.AutoPauseEnabled.EnemySighted = value;
      break;
      case AutoPauseState.MineSighted:
        this.AutoPauseEnabled.MineSighted = value;
      break;
      case AutoPauseState.PartyMemberKilled:
        this.AutoPauseEnabled.PartyMemberKilled = value;
      break;
      case AutoPauseState.ActionMenuUsed:
        this.AutoPauseEnabled.ActionMenuUsed = value;
      break;
      case AutoPauseState.NewTargetSelected:
        this.AutoPauseEnabled.NewTargetSelected = value;
      break;
    }
  }

}
