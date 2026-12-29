import { isCreature } from "@engine/module/guards/isCreature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { AILevel } from "@core/enums/module/AILevel";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import type { Creature } from "@engine/module/creature/Creature";

/**
 * True while a conversation is taking place (what GetIsConversationActive
 * reports).
 */
export function isConversationActive(): boolean {
  const cutscene = GameState.CutsceneManager;
  if(cutscene?.active && cutscene?.dialog && !cutscene?.ended){
    return true;
  }
  return GameState.Mode == EngineMode.DIALOG;
}

/**
 * ActionPauseConversation. A speaker who has died, or a party member who is
 * down, can't hold the conversation open: it stops instead of waiting for a
 * resume that will never come.
 */
export function pauseConversationFor(caller: GameObject | undefined): void {
  if(!caller?.commandable) return;
  const cutscene = GameState.CutsceneManager;
  if(isCreature(caller) && caller.getHP() <= 0 && (caller.isDead() || caller.isPartyMember())){
    if(cutscene.active && (caller === cutscene.owner || caller === cutscene.listener)){
      cutscene.endConversation(true);
    }
    return;
  }
  cutscene.pauseConversation(caller);
}

/**
 * ActionStartConversation clears the party leader's actions before the dialog
 * action is queued. TSL also clears the caller's own queue unless the script
 * passes bDontClearAllActions; K1 never clears the caller.
 */
export function clearActionsForStartConversation(
  caller: GameObject,
  partyLeader: GameObject | undefined,
  clearCaller: boolean,
): void {
  if(isCreature(partyLeader)){
    partyLeader.clearAllActions(true);
  }
  if(clearCaller && caller !== partyLeader){
    caller.clearAllActions(true);
  }
}

/** What a fallen party member is brought back with, in percent of its vitality. */
const CONVERSATION_REVIVE_PERCENT = 2;

/**
 * TSL: no conversation starts while the whole party is down. Otherwise the
 * fallen members get up for it, and the caller thinks more often from then on.
 * Returns whether the conversation may start.
 */
export function readyPartyForConversation(caller: GameObject, party: Creature[]): boolean {
  if(party[0] && !party.some((member) => member?.getHP() > 0)){
    return false;
  }
  for(const member of party.slice()){
    if(!member || member.getHP() > 0) continue;
    const effect = new GameState.GameEffectFactory.EffectResurrection();
    effect.setCreator(caller);
    effect.setInt(0, CONVERSATION_REVIVE_PERCENT);
    effect.setDurationType(GameEffectDurationType.INSTANT);
    member.isRaisable = true;
    member.addEffect(effect, GameEffectDurationType.INSTANT);
  }
  if(caller.aiLevel >= AILevel.VERY_LOW && caller.aiLevel < AILevel.HIGH){
    GameState.module?.aiScheduler?.setAILevel(caller, AILevel.HIGH);
  }
  return true;
}

/**
 * The checks ActionStartConversation makes before it queues the dialog action.
 * The party leader's actions are always cleared. While a conversation is
 * taking place nothing is queued and the caller keeps its actions, so a script
 * fired from inside a dialog cannot restart that dialog once it ends.
 * Returns whether the dialog action should be queued.
 */
export function prepareStartConversation(
  caller: GameObject,
  partyLeader: GameObject | undefined,
  clearCaller: boolean,
  readyForTSL: boolean = false,
): boolean {
  clearActionsForStartConversation(caller, partyLeader, false);
  if(isConversationActive()){
    return false;
  }
  if(readyForTSL && !readyPartyForConversation(caller, GameState.PartyManager.party)){
    return false;
  }
  if(clearCaller && caller !== partyLeader){
    caller.clearAllActions(true);
  }
  return true;
}
