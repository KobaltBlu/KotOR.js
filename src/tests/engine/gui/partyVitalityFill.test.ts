/**
 * KotOR's party health bar is green while poisoned and red otherwise; TSL
 * keeps the bar from its GUI file.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const gameState: any = { GameKey: 1 };
jest.mock('@engine/runtime/GameState', () => ({ GameState: gameState }));

import { GameEngineType } from '@core/enums/engine';
import { partyVitalityFill } from '@engine/gui/partyVitalityFill';

describe('partyVitalityFill', () => {
  it('is green while poisoned and red otherwise in KotOR', () => {
    gameState.GameKey = GameEngineType.KOTOR;
    expect(partyVitalityFill(true)).toBe('greenfill');
    expect(partyVitalityFill(false)).toBe('redfill');
  });

  it('leaves the TSL bar alone', () => {
    gameState.GameKey = GameEngineType.TSL;
    expect(partyVitalityFill(true)).toBeUndefined();
    expect(partyVitalityFill(false)).toBeUndefined();
  });
});
