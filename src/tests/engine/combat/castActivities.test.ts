/**
 * Casting any power ends stealth; in TSL six powers do not.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameKey: 'KOTOR' } }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { endActivitiesForCast } from '@engine/combat/spellCastGates';

const STEALTH = 1;
function stillHidden(game: GameEngineType, spellId: number){
  (GameState as any).GameKey = game;
  const caster: any = {
    activity: STEALTH, activityLocked: 0,
    activityManager(reason: number){
      if(reason === 1) this.activity &= this.activityLocked;
    },
  };
  endActivitiesForCast(caster, spellId);
  expect(caster.activityLocked).toBe(0);
  return !!(caster.activity & STEALTH);
}

describe('stealth and casting', () => {
  it('ends for every power in K1', () => {
    expect(stillHidden(GameEngineType.KOTOR, 11)).toBe(false);
    expect(stillHidden(GameEngineType.KOTOR, 181)).toBe(false);
  });
  it('is kept for six powers in TSL', () => {
    expect(stillHidden(GameEngineType.TSL, 11)).toBe(false);
    for(const id of [181, 182, 184, 200, 201, 269]) expect(stillHidden(GameEngineType.TSL, id)).toBe(true);
  });
});
