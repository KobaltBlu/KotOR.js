/**
 * @jest-environment node
 *
 * Pazaak card items name their card by the picture they use.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { PazaakCards } from '@core/enums/minigames/PazaakCards';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { PazaakManager } from '@engine/managers/PazaakManager';
import { GameState } from '@engine/runtime/GameState';

describe('PazaakManager.CardFromModelVariation', () => {
  afterEach(() => { delete (GameState as any).GameKey; });

  const card = (v: number) => PazaakManager.CardFromModelVariation(v);

  it('reads the ordinary cards alike in both games', () => {
    for(const game of [GameEngineType.KOTOR, GameEngineType.TSL]){
      (GameState as any).GameKey = game;
      expect([7, 12, 13, 18, 1, 6].map(card)).toEqual([
        PazaakCards.PLUS_1, PazaakCards.PLUS_6, PazaakCards.MINUS_1,
        PazaakCards.MINUS_6, PazaakCards.PLUS_MINUS_1, PazaakCards.PLUS_MINUS_6,
      ]);
    }
  });

  it('reads the special cards of TSL', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    expect([19, 20, 21, 22, 23].map(card)).toEqual([
      PazaakCards.PLUS_MINUS_1_OR_2, PazaakCards.DOUBLE, PazaakCards.TIE_BREAKER,
      PazaakCards.FLIP_2_AND_4, PazaakCards.FLIP_3_AND_6,
    ]);
  });
});
