import { FeedbackOption } from "@engine/enums/engine/FeedbackOption";
import { shareTip, tellTipSeen } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";

/** tutorial.2da rows shown in place of the player's first attack, and of one ordered too soon after it. */
const TUTORIAL_ATTACK = 34;
const TUTORIAL_ATTACK_MASH = 35;
/** A second attack order within this time brings up the button mash tutorial. */
const ATTACK_MASH_MS = 3000;

/**
 * TutorialManager — global tutorial.2da / NWScript path.
 *
 * Opcodes: SetTutorialWindowsEnabled (516), ShowTutorialWindow (517),
 * Get/SetButtonMashCheck (267/268). Seen bits: GameState.TutorialWindowTracker
 * (partytable PT_TUT_WND_SHOWN).
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file TutorialManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TutorialManager {

  /** Opcode 516 — scripts may disable popups mid-game (default on). */
  static windowsEnabled = true;

  /** Opcodes 267/268 — Endar Spire combat tutorial mash gate. */
  static buttonMashCheck = false;

  static #attackMashUntil = 0;

  /** @deprecated unused shell; prefer hasSeen/markSeen + TutorialWindowTracker */
  static state: boolean[] = [];

  static reset(){
    this.windowsEnabled = true;
    this.buttonMashCheck = false;
    this.#attackMashUntil = 0;
  }

  /**
   * Pure gate for ShowTutorialWindow (no GameState — Jest-safe).
   * : script enable AND Options "Tutorial Popups" AND not yet seen.
   */
  static shouldShowTutorialWindow(
    windowsEnabled: boolean,
    tutorialPopups: boolean,
    alreadySeen: boolean,
  ): boolean {
    return !!windowsEnabled && !!tutorialPopups && !alreadySeen;
  }

  /** Script enable AND Options Tutorial Popups (INI / Feedback). */
  static isPopupAllowed(): boolean {
    const popups = GameState.FeedbackMessageManager?.GetFeedbackTypeEnabled?.(
      FeedbackOption.TutorialPopups
    );
    // Default ON when FeedbackMessageManager not wired yet.
    const tutorialPopups = popups !== false;
    return this.shouldShowTutorialWindow(this.windowsEnabled, tutorialPopups, false);
  }

  static canShow(id: number): boolean {
    return this.isPopupAllowed() && !this.hasSeen(id);
  }

  static hasSeen(id: number): boolean {
    if(id < 0){ return true; }
    const tracker = GameState.TutorialWindowTracker;
    if(!tracker){ return false; }
    return !!tracker[id];
  }

  static markSeen(id: number){
    if(id < 0){ return; }
    if(!GameState.TutorialWindowTracker){
      GameState.TutorialWindowTracker = [];
    }
    GameState.TutorialWindowTracker[id] = 1;
    tellTipSeen(id);
  }

  /** For a message the story or the party's journal brings up, rather than a screen one player opened. */
  static showToEveryone(id: number): boolean {
    if(this.windowsEnabled) shareTip(id);
    return this.showWindow(id);
  }

  /**
   * ShowTutorialWindow — show tutorial.2da row `id` once if allowed.
   * `perform` is what the box interrupted; it runs once the last page is closed.
   * @returns true if a dialog was opened
   */
  static showWindow(id: number, perform?: () => void): boolean {
    if(!this.isPopupAllowed() || this.hasSeen(id)){
      return false;
    }
    const confirm = GameState.MenuManager?.InGameConfirm;
    if(!confirm?.ShowTutorialMessage){
      return false;
    }
    return confirm.ShowTutorialMessage(id, 0, perform) === true;
  }

  /**
   * The attack tutorials. The first one carries out the attack when it closes;
   * the button mash one drops the order that brought it up.
   * @returns true if a box opened, so the attack must not go ahead now
   */
  static interruptAttack(attack: () => void): boolean {
    const now = Date.now();
    if(now < this.#attackMashUntil && this.showWindow(TUTORIAL_ATTACK_MASH)) return true;
    if(this.showWindow(TUTORIAL_ATTACK, attack)) return true;
    this.#attackMashUntil = now + ATTACK_MASH_MS;
    return false;
  }

}
