import { PazaakCards } from '@core/enums/minigames/PazaakCards';
import { PazaakSideDeckSlots } from '@core/enums/minigames/PazaakSideDeckSlots';
import { PazaakTurnMode } from '@core/enums/minigames/PazaakTurnMode';

/** Set and match result messages. */
export const MSG_WIN_SET = 32334;
export const MSG_LOSE_SET = 32335;
export const MSG_WIN_MATCH = 32336;
export const MSG_LOSE_MATCH = 32337;
export const MSG_TIED = 32338;

/**
 * Result message for a finished set, picked after the winner's score is bumped:
 * the set that decides the match reports the match instead of the set.
 * @param result -1 tie, 0 player won the set, 1 opponent won the set
 */
export function pazaakSetResultMessage(result: number, winCountAfter: number, targetWins: number): number {
  if(result == PazaakTurnMode.PLAYER){
    return winCountAfter >= targetWins ? MSG_WIN_MATCH : MSG_WIN_SET;
  }
  if(result == PazaakTurnMode.OPPONENT){
    return winCountAfter >= targetWins ? MSG_LOSE_MATCH : MSG_LOSE_SET;
  }
  return MSG_TIED;
}

/**
 * The largest wager PlayPazaak allows: never more than the player's credits.
 * Zero or less means the game is played without a wager.
 */
export function clampPazaakMaxWager(maxWager: number, gold: number): number {
  if(maxWager <= 0){
    return 0;
  }
  return Math.max(Math.min(maxWager, gold), 0);
}

/**
 * Credits change at the end of a match: a win pays the wager, a loss costs it,
 * but never takes the player below zero credits.
 */
export function pazaakWinnings(won: boolean, wager: number, gold: number): number {
  if(wager <= 0){
    return 0;
  }
  return won ? wager : -Math.min(wager, Math.max(gold, 0));
}

/**
 * The match only starts once all ten side deck slots hold a card.
 */
export function isPazaakSideDeckComplete(sideDeck: Map<number, number>): boolean {
  for(let i = 0; i < PazaakSideDeckSlots.MAX_SLOTS; i++){
    const card = sideDeck.get(i);
    if(card == undefined || card == PazaakCards.INVALID){
      return false;
    }
  }
  return true;
}

/**
 * Hand cards the flip button works on: the plus/minus cards, and in TSL also
 * the Tie Breaker and the ±1/±2 card.
 */
export function isFlippablePazaakCard(cardId: number, isTSL: boolean): boolean {
  if(cardId >= PazaakCards.PLUS_MINUS_1 && cardId <= PazaakCards.PLUS_MINUS_6){
    return true;
  }
  return isTSL && (cardId === PazaakCards.TIE_BREAKER || cardId === PazaakCards.PLUS_MINUS_1_OR_2);
}

/**
 * Which game screen button ends the turn and which stands. K1 puts Continue on
 * X and Stand on Y; TSL swaps them.
 */
export function pazaakTurnButtons(isTSL: boolean): { endTurn: 'BTN_XTEXT' | 'BTN_YTEXT'; stand: 'BTN_XTEXT' | 'BTN_YTEXT' } {
  return isTSL
    ? { endTurn: 'BTN_YTEXT', stand: 'BTN_XTEXT' }
    : { endTurn: 'BTN_XTEXT', stand: 'BTN_YTEXT' };
}
