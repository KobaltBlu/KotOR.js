/**
 * TSL creatures with a MultiplierSet scale to the player level recorded when
 * they spawn. K1 creatures and party members never do.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => {
  const numbers = new Map<string, number>();
  const rows = [
    { vpmult: '0.0', tohitmult: '0.0', armormult: '0.0', damagemult: '0.0', savemult: '0.0', levelmult: '0.00' },
    { vpmult: '0.65', tohitmult: '0.9', armormult: '0.6', damagemult: '0.065', savemult: '0.8', levelmult: '0.75' },
    { vpmult: '0.65', tohitmult: '0.9', armormult: '0.70', damagemult: '0.09', savemult: '0.9', levelmult: '0.75' },
    { vpmult: '0.65', tohitmult: '0.95', armormult: '0.80', damagemult: '0.11', savemult: '1.0', levelmult: '0.75' },
  ];
  return {
    GameState: {
      GameKey: 'TSL',
      PartyManager: { SwitchedPlayerNPC: -1 },
      TwoDAManager: { datatables: new Map([['autobalance', { rows }]]) },
      GlobalVariableManager: {
        GetGlobalNumber: (name: string) => numbers.get(name) ?? 0,
        SetGlobalNumber: (name: string, value: number) => { numbers.set(name, value); },
        numbers,
      },
    },
  };
});

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import {
  applyAutoBalance,
  autoBalanceDamageMultiplier,
  repairUnscaledCreature,
  seedNewGameGlobals,
} from '@engine/module/creature/autoBalance';
import { createTestRuntimeContext } from '@engine/runtime/context';

const setPlayerLevel = (level: number) => GameState.GlobalVariableManager.SetGlobalNumber('G_PC_LEVEL', level);

/** A level 1 Sith soldier: 9 base vitality, Constitution 6, attack bonus 1. */
function soldier(over: any = {}): any {
  const host: any = {
    isPC: 0, inParty: false, multiplierSet: 2, pcLevelAtSpawn: 0,
    hitPoints: 9, currentHitPoints: 9, naturalAC: 0, effects: [], equipment: {},
    classes: [{ id: 0, level: 1, getBaseAttackBonus: () => 1, getACBonus: () => 0, getFortSaveBonus: () => 0, getRefSaveBonus: () => 0, getWillSaveBonus: () => 0 }],
    getCON: () => 6, getDEX: () => 10, getWIS: () => 10,
    getHasFeat: () => false, getAppearance: (): any => undefined, isDebilitated: () => false,
    isInvisibleToObserver: () => false, hasSeenObject: () => true, getHasSpell: () => false,
    isPartyMember(){ return this.inParty; },
    ...over,
  };
  const stats = new CreatureStatsService(host, createTestRuntimeContext());
  for(const name of ['getHP', 'setHP', 'getMaxHP', 'getTotalClassLevel', 'getBaseAttackBonus', 'getArmorClassVersus'] as const){
    host[name] = (...args: any[]) => (stats as any)[name](...args);
  }
  host.fortitude = () => (stats as any).getClassSavingThrowBonus(1);
  return host;
}

beforeEach(() => {
  (GameState as any).GameKey = GameEngineType.TSL;
  setPlayerLevel(13);
});

describe('a creature spawning for a level 13 player', () => {
  it('has its vitality, level, attack, defense, saves and damage dice scaled', () => {
    const c = soldier();
    applyAutoBalance(c);
    expect(c.pcLevelAtSpawn).toBe(13);
    expect(c.hitPoints).toBe(72);           // 9 x (trunc(11 x 0.65) + 1)
    expect(c.getTotalClassLevel()).toBe(9); // 1 - 1 + trunc(13 x 0.75)
    expect(c.getMaxHP()).toBe(54);          // 72 - 2 for each of 9 levels
    expect(c.getHP()).toBe(54);
    expect(c.getBaseAttackBonus()).toBe(12);
    expect(c.getArmorClassVersus()).toBe(19);
    expect(c.getArmorClassVersus(soldier())).toBe(19);
    expect(c.fortitude()).toBe(11);
    expect(autoBalanceDamageMultiplier(c)).toBe(2);
  });

  it('keeps the level it spawned at when the player levels up', () => {
    const c = soldier();
    applyAutoBalance(c);
    setPlayerLevel(20);
    expect(c.getTotalClassLevel()).toBe(9);
    expect(c.getBaseAttackBonus()).toBe(12);
  });

  it('is left alone in the party, without a set, and in K1', () => {
    const untouched = (c: any) => {
      applyAutoBalance(c);
      expect([c.hitPoints, c.getTotalClassLevel(), c.getBaseAttackBonus(), c.getArmorClassVersus(), c.fortitude(), autoBalanceDamageMultiplier(c)])
        .toEqual([9, 1, 1, 10, 0, 1]);
    };
    untouched(soldier({ inParty: true }));
    untouched(soldier({ multiplierSet: 0 }));
    (GameState as any).GameKey = GameEngineType.KOTOR;
    untouched(soldier());
  });
});

it('cuts results off using single precision table values', () => {
  setPlayerLevel(10);
  const c = soldier();
  applyAutoBalance(c);
  expect(c.getBaseAttackBonus()).toBe(9); // 1 + trunc(10 x 0.89999998)
});

it('a level 1 player meets creatures at their own vitality', () => {
  setPlayerLevel(1);
  const c = soldier();
  applyAutoBalance(c);
  expect(c.hitPoints).toBe(9);
  expect(c.getTotalClassLevel()).toBe(0);
  expect(autoBalanceDamageMultiplier(c)).toBe(1);
});

describe('creatures from saves made before scaling', () => {
  it('are scaled once', () => {
    const c = soldier();
    repairUnscaledCreature(c);
    repairUnscaledCreature(c);
    expect(c.hitPoints).toBe(72);
  });

  it('stay as they are when dead, or when the player level is unknown', () => {
    const dead = soldier({ currentHitPoints: 0, getCON: () => 10 });
    repairUnscaledCreature(dead);
    expect(dead.hitPoints).toBe(9);

    setPlayerLevel(0);
    const c = soldier();
    repairUnscaledCreature(c);
    expect(c.pcLevelAtSpawn).toBe(0);
    expect(c.hitPoints).toBe(9);
  });
});

it('a new TSL game starts at player level 1 and neutral; K1 has no such globals', () => {
  const numbers: Map<string, number> = (GameState.GlobalVariableManager as any).numbers;
  numbers.clear();
  (GameState as any).GameKey = GameEngineType.KOTOR;
  seedNewGameGlobals();
  expect(numbers.size).toBe(0);
  (GameState as any).GameKey = GameEngineType.TSL;
  seedNewGameGlobals();
  expect(Object.fromEntries(numbers)).toEqual({ G_PC_LEVEL: 1, G_PC_Align_Val: 50 });
});
