/**
 * @jest-environment node
 *
 * A confused creature counts as debilitated in K1 but not in TSL.
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { CreatureCombatService } from '@engine/module/creature/CreatureCombatService';

const saved = { ...GameState } as any;
afterEach(() => {
  for(const key of ['GameKey']) (GameState as any)[key] = saved[key];
});

describe('a confused creature', () => {
  const debilitated = (game: GameEngineType) => {
    (GameState as any).GameKey = game;
    const effects = [{ type: GameEffectType.EffectSetState, applied: true }];
    const host = new Proxy({} as any, { get: (_t, key) => key === 'effects' ? effects : () => key === 'isConfused' });
    return new CreatureCombatService(host, {} as any).isDebilitated();
  };

  it('is debilitated in K1 only', () => {
    expect(debilitated(GameEngineType.KOTOR)).toBe(true);
    expect(debilitated(GameEngineType.TSL)).toBe(false);
  });
});
