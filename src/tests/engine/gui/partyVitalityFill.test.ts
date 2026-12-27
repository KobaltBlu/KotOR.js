/**
 * The party health bar is green while poisoned and red otherwise: by its
 * texture in KotOR, by its colour in TSL.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const gameState: any = { GameKey: 1 };
jest.mock('@engine/runtime/GameState', () => ({ GameState: gameState }));

import { GameEngineType } from '@core/enums/engine';
import { partyVitalityColour, partyVitalityFill } from '@engine/gui/partyVitalityFill';

describe('partyVitalityFill', () => {
  it('is green while poisoned and red otherwise in KotOR', () => {
    gameState.GameKey = GameEngineType.KOTOR;
    expect(partyVitalityFill(true)).toBe('greenfill');
    expect(partyVitalityFill(false)).toBe('redfill');
    expect(partyVitalityColour(true)).toBeUndefined();
  });

  it('keeps the texture of the TSL bar and colours it', () => {
    gameState.GameKey = GameEngineType.TSL;
    expect(partyVitalityFill(true)).toBeUndefined();
    expect(partyVitalityFill(false)).toBeUndefined();
    expect(partyVitalityColour(true)).toEqual({ r: 0.28, g: 0.92, b: 0.11 });
    expect(partyVitalityColour(false)).toEqual({ r: 0.74, g: 0.11, b: 0 });
  });
});
