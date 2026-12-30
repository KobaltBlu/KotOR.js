import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { FeedbackOption } from "@engine/enums/engine/FeedbackOption";
import { UIIconTimerType } from "@engine/enums/engine/UIIconTimerType";
import { StatusRow, StatusSummaryState, StatusUpdate } from "@engine/rules/StatusSummary";
import { isCreature } from "@engine/module/guards/isCreature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameEngineType } from "@core/enums/engine";
import { isMultiplayerGuest } from "@engine/multiplayer/multiplayerRole";

/** Seconds the game must be free (no conversation, menu or popup) before the summary opens. */
const SHOW_DELAY = 0.25;

/** HUD icon flashed for each panel row. */
const ROW_ICONS: Partial<Record<StatusRow, UIIconTimerType>> = {
  [StatusRow.JOURNAL]: UIIconTimerType.JOURNAL_ENTRY_ADDED,
  [StatusRow.CREDITS]: UIIconTimerType.CREDITS_RECEIVED,
  [StatusRow.XP]: UIIconTimerType.PLOT_XP_RECEIVED,
  [StatusRow.STEALTH_XP]: UIIconTimerType.STEALTH_XP_RECEIVED,
  [StatusRow.DARK_SIDE]: UIIconTimerType.DARK_SHIFT,
  [StatusRow.LIGHT_SIDE]: UIIconTimerType.LIGHT_SHIFT,
  [StatusRow.ITEM_RECEIVED]: UIIconTimerType.ITEM_RECEIVED,
  [StatusRow.ITEM_LOST]: UIIconTimerType.ITEM_LOST,
};

const LEVEL_DIALOG_FIRED = '000_Level_Dlg_Fired';

/** A talk-table string with its <CUSTOM0> token filled in. */
function statusText(strRef: number, token?: string): string {
  const value = GameState.TLKManager.GetStringById(strRef)?.Value ?? '';
  return token === undefined ? value : value.split('<CUSTOM0>').join(token);
}

/**
 * StatusSummaryManager class.
 *
 * Collects what happened during a conversation or script (journal entries,
 * credits, experience, alignment shifts, items, influence) and, once play
 * resumes, shows it in the Status Summary panel. With the panel turned off in
 * the Feedback options, only the HUD icons flash.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file StatusSummaryManager.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class StatusSummaryManager {

  static state = new StatusSummaryState();
  private static showTimer = 0;

  /** Forget everything (new game or loaded save). */
  static Reset(){
    this.state = new StatusSummaryState();
    this.showTimer = 0;
  }

  static UpdateStatus(type: StatusUpdate, value: number = 0){
    if(GameState.isLoadingSave) return;
    this.state.update(type, value);
  }

  /** An item the party received, listed by name in the panel. */
  static AddItemReceived(name: string){
    if(GameState.isLoadingSave) return;
    if(this.state.suppressed > 0){
      this.state.suppressed--;
      return;
    }
    if(name) this.state.itemsReceived.push(name);
    this.state.update(StatusUpdate.ITEM_RECEIVED);
  }

  /** SuppressStatusSummaryEntry: ignore the next `count` updates (replaces, 0 clears). */
  static Suppress(count: number){
    this.state.suppressed = Math.max(0, count | 0);
  }

  /**
   * A script moved a party member's alignment. The points are what the script
   * asked for (positive is light side), even when the alignment was already at its end.
   */
  static AlignmentShifted(creature: GameObject | undefined, shift: number){
    if(!shift || !isCreature(creature) || !creature.isPartyMember()) return;
    this.UpdateStatus(shift > 0 ? StatusUpdate.LIGHT_SIDE : StatusUpdate.DARK_SIDE, shift);
  }

  /** Each frame in game: open the summary once play has been free for a moment. */
  static Update(delta: number){
    if(!this.state.pending || !this.canShow()){
      this.showTimer = 0;
      return;
    }
    this.showTimer += delta;
    if(this.showTimer < SHOW_DELAY) return;
    this.showTimer = 0;
    this.Show();
  }

  static canShow(): boolean {
    if(GameState.Mode !== EngineMode.INGAME) return false;
    if(GameState.isLoadingSave || GameState.loadingModule) return false;
    const menus = GameState.MenuManager;
    if(!menus || menus.activeModals.length > 0) return false;
    const top = menus.GetCurrentMenu?.();
    if(top && top !== menus.InGameOverlay) return false;
    if(GameState.FadeOverlayManager?.isObscuring?.()) return false;
    if(GameState.CutsceneManager?.active) return false;
    return true;
  }

  static Show(){
    const state = this.state;
    const panel = GameState.MenuManager?.MenuStatusSummary;
    const panelEnabled = GameState.FeedbackMessageManager?.GetFeedbackTypeEnabled?.(FeedbackOption.StatusSummary) !== false;
    if(state.displayPending && panelEnabled && panel){
      this.playPendingSounds();
      const rows = state.rows(statusText);
      this.flash(rows.map((r) => r.row), true);
      panel.onClosed = () => this.afterSummary();
      panel.open();
      panel.setRows(rows, state.lightShift > state.darkShift);
      const journal = rows.some((r) => r.row === StatusRow.JOURNAL);
      state.reset();
      if(journal) GameState.TutorialManager?.showToEveryone?.(14);
      return;
    }
    this.playPendingSounds();
    this.flash(state.rows(() => '').map((r) => r.row), false);
    state.reset();
    this.afterSummary();
  }

  /** After the summary: the alignment movie and the level-up prompt scripts. */
  private static afterSummary(){
    // Scripts run on the host's machine only.
    if(isMultiplayerGuest()) return;
    this.runScript('k_align_movie');
    this.levelUpPrompt();
  }

  /** Once per game, the first time the player can level up. */
  private static levelUpPrompt(){
    const pc = GameState.PartyManager?.Player;
    if(!pc?.canLevelUp?.()) return;
    const globals = GameState.GlobalVariableManager;
    try{
      if(globals.GetGlobalNumber(LEVEL_DIALOG_FIRED)) return;
      globals.SetGlobalNumber(LEVEL_DIALOG_FIRED, 1);
    }catch(_e){
      return;
    }
    this.runScript('k_level_dlg');
  }

  private static runScript(resref: string){
    try{
      const script = GameState.NWScript.Load(resref);
      script?.run(GameState.module?.area);
    }catch(_e){
      // Not every game ships every script.
    }
  }

  /**
   * Only the side that gained more flashes, and neither when they are even.
   * Credits that came to nothing flash only beside the panel.
   */
  private static flash(rows: StatusRow[], panelShown: boolean){
    const icons = GameState.UINotificationManager;
    if(!icons) return;
    const { darkShift, lightShift, credits } = this.state;
    for(const row of rows){
      if(row === StatusRow.DARK_SIDE && darkShift <= lightShift) continue;
      if(row === StatusRow.LIGHT_SIDE && lightShift <= darkShift) continue;
      if(row === StatusRow.CREDITS && !credits && !panelShown) continue;
      const icon = ROW_ICONS[row];
      if(icon !== undefined) icons.EnableUINotificationIconType(icon);
    }
  }

  private static playPendingSounds(){
    const state = this.state;
    // Only TSL marks an alignment shift with a sound and a visual on the
    // party's leader; KotOR plays just the level up and quest sounds.
    const tsl = GameState.GameKey == GameEngineType.TSL;
    if(!tsl) state.clearAlignmentSounds();
    const sounds = GameState.TwoDAManager?.datatables?.get('guisounds');
    for(const row of state.pendingSounds()){
      const resref = sounds?.rows?.[row]?.soundresref;
      if(resref && resref !== '****') void GameState.guiAudioEmitter?.playSound?.(resref);
    }
    const vfx = state.pendingAlignmentVfx();
    const leader = GameState.PartyManager?.party?.[0];
    if(vfx !== undefined && leader){
      const effect = new GameState.GameEffectFactory.EffectVisualEffect();
      effect.setCreator(leader);
      effect.setInt(0, vfx);
      leader.addEffect(effect);
    }
    state.clearAlignmentSounds();
  }

}
