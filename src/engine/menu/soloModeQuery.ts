import { EngineState } from "@engine/enums/engine/EngineState";
import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { isMultiplayer } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";

const TLK_SOLO_ON = 37889;
const TLK_SOLO_OFF = 37891;
const TLK_SOLO_OFF_ENDS_STEALTH = 37892;

/**
 * Ask before solo mode is turned on or off. The game waits for the answer.
 * Refused with an error sound when nobody else is along, the leader is down or
 * a conversation or area change is under way.
 */
export function askSoloMode(): void {
  const party = GameState.PartyManager.party;
  const leader = GameState.PartyManager.getCurrentPlayer();
  if(party.length < 2 || !leader || leader.isDead() || GameState.CutsceneManager?.active || GameState.loadingModule){
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_error');
    return;
  }

  const paused = !isMultiplayer() && GameState.State === EngineState.RUNNING;
  if(paused) GameState.AutoPauseManager.SetPausedByCombat(true, AutoPauseState.Generic);
  const resume = () => {
    if(paused && GameState.State === EngineState.PAUSED) GameState.AutoPauseManager.SetPausedByCombat(false);
  };

  const solo = !!GameState.SOLOMODE;
  const question = !solo ? TLK_SOLO_ON : leader.stealthMode ? TLK_SOLO_OFF_ENDS_STEALTH : TLK_SOLO_OFF;
  GameState.MenuManager.InGameConfirm.showConfirmDialog(question, () => {
    resume();
    GameState.PartyManager.setSoloMode(!solo);
  }, resume);
}
