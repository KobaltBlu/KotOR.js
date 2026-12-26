/**
 * @jest-environment node
 *
 * TSL: Kreia's alignment leans on the player's Charisma modifier, and a
 * confused creature doesn't count as debilitated.
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { Creature } from '@engine/module/creature/Creature';
import { CreatureCombatService } from '@engine/module/creature/CreatureCombatService';

const saved = { ...GameState } as any;
afterEach(() => {
  for(const key of ['GameKey', 'SWRuleSet', 'PartyManager', 'GlobalVariableManager']) (GameState as any)[key] = saved[key];
});

describe("Kreia's alignment", () => {
  function kreia(charisma: number, influence: number, playerAlignment: number): number {
    Object.assign(GameState as any, {
      GameKey: GameEngineType.TSL,
      SWRuleSet: { GetInfluenceByTag: () => ({ baseInfluence: 50 }) },
      PartyManager: {
        Player: { getCHA: () => charisma, getGoodEvil: () => playerAlignment, getHasFeat: () => false, classes: [] },
        npcIdFromTag: () => 6, getInfluence: () => influence,
      },
      GlobalVariableManager: { GetGlobalNumber: () => playerAlignment },
    });
    let result = -1;
    Creature.prototype.handleAlignmentInfluence.call({
      getTag: () => 'Kreia', npcId: 6, baseGoodEvil: 50, goodEvil: 50,
      setGoodEvilQuiet: (value: number) => { result = value; },
    } as any);
    return result;
  }

  it('adds three times the Charisma modifier to her influence', () => {
    // influence 60 + 3 * 2 = 66, light side player: 50 + 50 * 0.32
    expect(kreia(14, 60, 100)).toBe(66);
    expect(kreia(8, 60, 100)).toBe(57);
  });

  it('is cut to a whole number', () => {
    // 50 + 50 * 0.32 * 0.9 = 64.4; 50 + 50 * 0.38 * 0.98 = 68.62
    expect(kreia(14, 60, 95)).toBe(64);
    expect(kreia(16, 60, 99)).toBe(68);
  });
});

describe('a confused creature', () => {
  const debilitated = (game: GameEngineType) => {
    (GameState as any).GameKey = game;
    const host = new Proxy({} as any, { get: (_t, key) => () => key === 'isConfused' });
    return new CreatureCombatService(host, {} as any).isDebilitated();
  };

  it('is debilitated in K1 only', () => {
    expect(debilitated(GameEngineType.KOTOR)).toBe(true);
    expect(debilitated(GameEngineType.TSL)).toBe(false);
  });
});
