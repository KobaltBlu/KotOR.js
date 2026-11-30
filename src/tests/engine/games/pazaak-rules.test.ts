/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { PazaakCards } from '@core/enums/minigames/PazaakCards';
import {
  MSG_LOSE_MATCH,
  MSG_LOSE_SET,
  MSG_TIED,
  MSG_WIN_MATCH,
  MSG_WIN_SET,
  clampPazaakMaxWager,
  isFlippablePazaakCard,
  isPazaakSideDeckComplete,
  pazaakSetResultMessage,
  pazaakTurnButtons,
  pazaakWinnings,
} from '@engine/minigames/pazaak-rules';
import { pazaakSetOrMatchSfx } from '@engine/minigames/pazaak-sfx';

describe('Pazaak set result messages', () => {
  it('reports a won or lost set before the match is decided', () => {
    expect(pazaakSetResultMessage(0, 1, 3)).toBe(MSG_WIN_SET);
    expect(pazaakSetResultMessage(0, 2, 3)).toBe(MSG_WIN_SET);
    expect(pazaakSetResultMessage(1, 2, 3)).toBe(MSG_LOSE_SET);
  });

  it('reports the match on the deciding set', () => {
    expect(pazaakSetResultMessage(0, 3, 3)).toBe(MSG_WIN_MATCH);
    expect(pazaakSetResultMessage(1, 3, 3)).toBe(MSG_LOSE_MATCH);
  });

  it('reports a tie with no score change', () => {
    expect(pazaakSetResultMessage(-1, 0, 3)).toBe(MSG_TIED);
  });

  it('uses the game string ids', () => {
    expect([MSG_WIN_SET, MSG_LOSE_SET, MSG_WIN_MATCH, MSG_LOSE_MATCH, MSG_TIED])
      .toEqual([32334, 32335, 32336, 32337, 32338]);
  });

  it('pairs each message with the matching sound', () => {
    expect(pazaakSetOrMatchSfx('player', 3, 3)).toBe('mgs_winmatch');
    expect(pazaakSetOrMatchSfx('opponent', 1, 3)).toBe('mgs_loseset');
  });
});

describe('Pazaak wager', () => {
  it('caps the wager at the player\'s credits', () => {
    expect(clampPazaakMaxWager(100, 40)).toBe(40);
    expect(clampPazaakMaxWager(100, 500)).toBe(100);
  });

  it('plays without a wager when there is no maximum or no credits', () => {
    expect(clampPazaakMaxWager(0, 500)).toBe(0);
    expect(clampPazaakMaxWager(-5, 500)).toBe(0);
    expect(clampPazaakMaxWager(100, 0)).toBe(0);
  });

  it('pays the wager on a win and costs it on a loss, never below zero', () => {
    expect(pazaakWinnings(true, 50, 10)).toBe(50);
    expect(pazaakWinnings(false, 50, 200)).toBe(-50);
    expect(pazaakWinnings(false, 50, 20)).toBe(-20);
    expect(pazaakWinnings(true, 0, 20)).toBe(0);
  });
});

describe('Pazaak side deck', () => {
  it('needs all ten slots filled before the match starts', () => {
    const deck = new Map<number, number>();
    for(let i = 0; i < 10; i++){ deck.set(i, PazaakCards.PLUS_1); }
    expect(isPazaakSideDeckComplete(deck)).toBe(true);
    deck.set(4, PazaakCards.INVALID);
    expect(isPazaakSideDeckComplete(deck)).toBe(false);
    deck.delete(4);
    expect(isPazaakSideDeckComplete(deck)).toBe(false);
  });
});

describe('Pazaak flip cards', () => {
  it('K1 flips only the plus/minus cards', () => {
    expect(isFlippablePazaakCard(PazaakCards.PLUS_MINUS_1, false)).toBe(true);
    expect(isFlippablePazaakCard(PazaakCards.PLUS_MINUS_6, false)).toBe(true);
    expect(isFlippablePazaakCard(PazaakCards.PLUS_3, false)).toBe(false);
    expect(isFlippablePazaakCard(PazaakCards.MINUS_6, false)).toBe(false);
    expect(isFlippablePazaakCard(PazaakCards.TIE_BREAKER, false)).toBe(false);
  });

  it('TSL also flips the Tie Breaker and the ±1/±2 card', () => {
    expect(isFlippablePazaakCard(PazaakCards.TIE_BREAKER, true)).toBe(true);
    expect(isFlippablePazaakCard(PazaakCards.PLUS_MINUS_1_OR_2, true)).toBe(true);
    expect(isFlippablePazaakCard(PazaakCards.DOUBLE, true)).toBe(false);
    expect(isFlippablePazaakCard(PazaakCards.FLIP_2_AND_4, true)).toBe(false);
  });
});

describe('Pazaak turn buttons', () => {
  it('K1 continues on X and stands on Y', () => {
    expect(pazaakTurnButtons(false)).toEqual({ endTurn: 'BTN_XTEXT', stand: 'BTN_YTEXT' });
  });

  it('TSL stands on X and continues on Y', () => {
    expect(pazaakTurnButtons(true)).toEqual({ endTurn: 'BTN_YTEXT', stand: 'BTN_XTEXT' });
  });
});
