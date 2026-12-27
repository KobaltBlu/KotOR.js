import type { SharedBody, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import { GameState } from "@engine/runtime/GameState";
import { DialogMessageEntry } from "@engine/world/DialogMessageEntry";

/** The lists of the messages screen. Sent, so never renumber one. */
export enum LogList {
  Feedback = 0,
  /** TSL keeps what happens in a fight apart. */
  Combat = 1,
  Dialog = 2,
}

/** On a guest: writes down what the host's game did, as this player's own settings have it. */
export function showLog({ list, speaker, words, color, type, always }: SharedBody<SharedEvent.Log>): void {
  if(list === LogList.Combat) GameState.PartyManager.AddCombatMessage(words, color, type);
  else if(list === LogList.Dialog) GameState.DialogMessageManager.AddEntry(new DialogMessageEntry(speaker, words));
  else GameState.FeedbackMessageManager.AddMessage(words, color, type, { bypassStatusSummary: always });
}
