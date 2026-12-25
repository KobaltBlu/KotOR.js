/**
 * Maximum vitality and Force points are worked out from levels, attributes
 * and feats, and current values move with them.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'KOTOR', PartyManager: { SwitchedPlayerNPC: -1 }, SWRuleSet: { feats: [] as any[] } },
}));

jest.mock('@engine/gui', () => ({ LBL_3DView: class {} }));
jest.mock('@engine/module/creature/Creature', () => ({ createDefaultPartyFollowInfo: jest.fn() }));
jest.mock('@engine/runtime/ModuleLoadCoordinator', () => ({ ModuleLoadCoordinator: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: {} }));
jest.mock('@engine/odyssey', () => ({ OdysseyModel: class {} }));
jest.mock('@engine/loaders', () => ({ MDLLoader: {}, ResourceLoader: {} }));

import { GameEngineType } from '@core/enums/engine';
import { GameState } from '@engine/runtime/GameState';
import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { LevelUpManager } from '@engine/managers/LevelUpManager';
import { CharGenManager } from '@engine/managers/CharGenManager';
import { playerLevelDice, playerMaxHitPoints } from '@engine/rules/characterVitals';
import { createTestRuntimeContext } from '@engine/runtime/context';

const cls = (id: number, level: number, hitdie: number, forcedie = 0) => ({
  id, level, hitdie, forcedie, spells: [] as any[], isJedi: () => forcedie > 0, addSpell: jest.fn(),
});
const record = (classId: number, hpChange: number, fpChange = 0) => ({ classId, hpChange, fpChange });

function creature(over: any = {}): any {
  const feats: number[] = over.featIds ?? [];
  const host: any = {
    isPC: 1, race: 6, con: 14, wis: 14, cha: 14, conBonus: 0, wisBonus: 0,
    hitPoints: 0, currentHitPoints: 0, forcePoints: 0, currentForce: 0, bonusForcePoints: 0,
    classes: [], levelStats: [], skills: [], effects: [],
    getCON(){ return this.con + this.conBonus; },
    getWIS(){ return this.wis + this.wisBonus; },
    getCHA(){ return this.cha; },
    getHasFeat: (id: number) => feats.includes(id),
    getHasSpell: () => false,
    addFeat: (f: any) => { feats.push(f?.id ?? f); },
    ...over,
  };
  const stats = new CreatureStatsService(host, createTestRuntimeContext());
  for(const name of ['getHP', 'setHP', 'addHP', 'getMaxHP', 'getFP', 'setFP', 'getMaxFP', 'getTotalClassLevel'] as const){
    host[name] = (...args: any[]) => (stats as any)[name](...args);
  }
  host.stats = stats;
  return host;
}

const draft = (over: any): any => ({
  attributeIndex: -1, hpChange: 6, fpChange: 0, hasAbilityStep: false, hasFeatsStep: false, hasPowersStep: false,
  featPicksRemaining: 0, powerPicksRemaining: 0, skillPointsBudget: 0, skillPointsRemaining: 0,
  skillRankChanges: [], feats: [], spellsAdded: [], spellsRemoved: [], grantedSpells: [], ...over,
});

beforeEach(() => {
  (GameState as any).GameKey = GameEngineType.KOTOR;
  (GameState as any).PartyManager.SwitchedPlayerNPC = -1;
  jest.spyOn(LevelUpManager, 'fireOnPlayerLevelUp').mockImplementation(() => {});
  jest.spyOn(LevelUpManager, 'grantedFeatIds').mockReturnValue([]);
});

describe('a new character', () => {
  it('a Scoundrel with Constitution 14 starts with 8 vitality, full', () => {
    const pc = creature({ classes: [cls(2, 1, 6)] });
    expect(pc.getMaxHP()).toBe(8); // the creation screen reads this before the game starts
    CharGenManager.seedInitialLevelStat(pc);
    expect(pc.hitPoints).toBe(6);
    expect(pc.getHP()).toBe(8);
    expect(pc.getMaxHP()).toBe(8);
  });

  it('a TSL Consular with Wisdom 14 starts with 10 Force points, full', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    const pc = creature({ classes: [cls(4, 1, 6, 8)] });
    CharGenManager.seedInitialLevelStat(pc);
    expect([pc.getFP(), pc.getMaxFP()]).toEqual([10, 10]);
  });
});

describe('player vitality rule', () => {
  const none = () => false;

  it('every level is worth at least 1 before Toughness', () => {
    const dice = [{ hitDie: 1, forceDie: 0 }, { hitDie: 6, forceDie: 0 }];
    expect(playerMaxHitPoints(dice, 6, none, GameEngineType.KOTOR)).toBe(1 + 4);
    expect(playerMaxHitPoints(dice, 6, (id) => id === 84, GameEngineType.KOTOR)).toBe(2 + 5);
  });

  it('War Veteran adds 25 once, in TSL only', () => {
    const dice = Array.from({ length: 10 }, () => ({ hitDie: 10, forceDie: 0 }));
    expect(playerMaxHitPoints(dice, 10, (id) => id === 206, GameEngineType.TSL)).toBe(125);
    expect(playerMaxHitPoints(dice, 10, (id) => id === 206, GameEngineType.KOTOR)).toBe(100);
  });

  it('levels missing from the history use the dice of their class', () => {
    const dice = playerLevelDice([cls(2, 7, 6), cls(3, 9, 10, 4)], [record(3, 10, 4), record(3, 10, 4)]);
    expect(dice).toHaveLength(16);
    expect(playerMaxHitPoints(dice, 12, (id) => id === 84, GameEngineType.KOTOR)).toBe(164);
  });
});

describe('attribute changes', () => {
  it('Constitution moves maximum and current vitality for every level, and back', () => {
    const pc = creature({ classes: [cls(2, 3, 6)], hitPoints: 18, levelStats: [record(2, 6), record(2, 6), record(2, 6)] });
    pc.setHP(10);
    expect([pc.getHP(), pc.getMaxHP()]).toEqual([10, 24]);
    pc.conBonus = 4;
    expect([pc.getHP(), pc.getMaxHP()]).toEqual([16, 30]);
    pc.conBonus = 0;
    expect([pc.getHP(), pc.getMaxHP()]).toEqual([10, 24]);
  });

  it('losing a Constitution bonus can kill', () => {
    const pc = creature({ classes: [cls(2, 3, 6)], hitPoints: 18, conBonus: 4 });
    pc.setHP(4);
    pc.conBonus = 0;
    expect(pc.getHP()).toBe(-2);
  });

  it('Wisdom moves maximum and current Force points', () => {
    const pc = creature({ classes: [cls(4, 2, 6, 8)], forcePoints: 16 });
    pc.setFP(12);
    expect(pc.getMaxFP()).toBe(2 * (8 + 2 + 2));
    pc.wisBonus = 4;
    expect([pc.getFP(), pc.getMaxFP()]).toEqual([16, 28]);
  });

  it('companions use base vitality plus the bonus per level, also while the player plays them', () => {
    const companion = creature({ isPC: 0, classes: [cls(0, 4, 10)], hitPoints: 50, currentHitPoints: 50 });
    expect([companion.getHP(), companion.getMaxHP()]).toEqual([58, 58]);
    (GameState as any).PartyManager.SwitchedPlayerNPC = 2;
    companion.isPC = 1;
    expect(companion.getMaxHP()).toBe(58);
  });
});

describe('flat Force bonuses', () => {
  const consular = (over: any = {}) => creature({ classes: [cls(4, 1, 6, 8)], forcePoints: 8, ...over });
  const mastery = [{ type: 0x6D }];

  it('dark side mastery gives a Consular 50, and no other Jedi', () => {
    expect(consular({ effects: mastery }).getMaxFP()).toBe(8 + 2 + 2 + 50);
    expect(creature({ classes: [cls(3, 1, 10, 4)], effects: mastery }).getMaxFP()).toBe(4 + 2 + 2);
    expect(consular({ isPC: 0, effects: mastery }).getMaxFP()).toBe(8 + 2 + 2 + 50);
  });

  it('bonus Force points count in TSL only', () => {
    expect(consular({ bonusForcePoints: 5 }).getMaxFP()).toBe(12);
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(consular({ bonusForcePoints: 5 }).getMaxFP()).toBe(8 + 2 + 5);
  });
});

describe('levelling up', () => {
  it('refills vitality and grows the base, for the player and for companions', () => {
    const pc = creature({ con: 12, featIds: [84], classes: [cls(2, 2, 6)], hitPoints: 12, levelStats: [record(2, 6), record(2, 6)] });
    pc.setHP(5);
    expect(LevelUpManager.applyLevelUp(pc, draft({ classId: 2, newClassLevel: 3, newTotalLevel: 3 }))).toBe(true);
    expect([pc.getHP(), pc.getMaxHP(), pc.hitPoints]).toEqual([24, 24, 18]);

    const companion = creature({ isPC: 0, con: 12, classes: [cls(0, 4, 10)], hitPoints: 50, currentHitPoints: 50 });
    LevelUpManager.applyLevelUp(companion, draft({ classId: 0, newClassLevel: 5, newTotalLevel: 5, hpChange: 10 }));
    expect([companion.getMaxHP(), companion.hitPoints]).toEqual([65, 60]);
  });

  it('a Constitution raise counts for every level', () => {
    const pc = creature({ con: 13, classes: [cls(2, 3, 6)], levelStats: [record(2, 6), record(2, 6), record(2, 6)] });
    LevelUpManager.applyLevelUp(pc, draft({ classId: 2, newClassLevel: 4, newTotalLevel: 4, attributeIndex: 2 }));
    expect(pc.con).toBe(14);
    expect(pc.getMaxHP()).toBe(4 * 8);
  });

  it('gives the Force die plus the ability bonus, without refilling spent points', () => {
    const pc = creature({ wis: 14, cha: 12, classes: [cls(3, 9, 10, 4)], forcePoints: 36 });
    pc.setFP(10);
    expect(pc.getMaxFP()).toBe(63);
    LevelUpManager.applyLevelUp(pc, draft({ classId: 3, newClassLevel: 10, newTotalLevel: 10, hpChange: 10, fpChange: 4 }));
    expect([pc.getFP(), pc.getMaxFP()]).toEqual([17, 70]);
  });
});

describe('older saves', () => {
  it('a companion whose base never grew keeps its levelled-up maximum', () => {
    const companion = creature({ isPC: 0, con: 12, classes: [cls(0, 6, 10)], hitPoints: 50, currentHitPoints: 40 });
    companion.stats.reconcileSavedVitals(66);
    expect([companion.hitPoints, companion.getHP(), companion.getMaxHP()]).toEqual([60, 56, 66]);
    companion.stats.reconcileSavedVitals(66);
    expect([companion.hitPoints, companion.getHP(), companion.getMaxHP()]).toEqual([60, 56, 66]);
  });

  it('a base that already holds every hit die is left alone', () => {
    const companion = creature({ isPC: 0, con: 14, classes: [cls(0, 18, 10)], hitPoints: 180, currentHitPoints: 180 });
    companion.stats.reconcileSavedVitals(270);
    expect(companion.hitPoints).toBe(180);
  });

  it('current Force points stored as an absolute number do not go over the maximum', () => {
    const companion = creature({ isPC: 0, classes: [cls(4, 5, 6, 8)], forcePoints: 40, currentForce: 60 });
    companion.stats.reconcileSavedVitals(undefined);
    expect([companion.getFP(), companion.getMaxFP()]).toEqual([60, 60]);
  });
});

describe('alive without working out the maximum', () => {
  it.each([[GameEngineType.KOTOR], [GameEngineType.TSL]])('never says so of a creature with no vitality left (%s)', (game) => {
    (GameState as any).GameKey = game;
    let settled = 0;
    for(const isPC of [0, 1]) for(const level of [0, 1, 5, 20]) for(const con of [1, 3, 10, 18, 30]) for(const featIds of [[], [84], [124, 95], [206, 225]])
      for(const base of [-5, 0, 1, 12, 90]) for(const damage of [-4, 0, 1, level - 1, level, level + 1, 40, 200]){
        const c = creature({ isPC, con, featIds, hitPoints: base, currentHitPoints: base - damage, classes: level ? [cls(0, level, 10)] : [] });
        if(!c.stats.isDamageBelowLeastMaxHP()) continue;
        settled++;
        if(c.getHP() <= 0) throw new Error(JSON.stringify({ game, isPC, level, con, featIds, base, damage, hp: c.getHP() }));
      }
    expect(settled).toBeGreaterThan(1000);
  });

  it('settles an unhurt creature and leaves a badly hurt one to getHP', () => {
    const hurt = (damage: number) => creature({ isPC: 0, hitPoints: 30, currentHitPoints: 30 - damage, classes: [cls(0, 4, 10)] }).stats.isDamageBelowLeastMaxHP();
    expect([hurt(0), hurt(3), hurt(4), hurt(100)]).toEqual([true, true, false, false]);
  });
});

describe('alive before the feats are counted', () => {
  it('never says alive when the full sum says dead, and settles most of the rest', () => {
    let settled = 0, alive = 0;
    for(const game of [GameEngineType.KOTOR, GameEngineType.TSL]){
      (GameState as any).GameKey = game;
      for(const isPC of [0, 1]) for(const con of [3, 9, 14, 20]) for(const level of [0, 1, 8]) for(const base of [1, 10, 60]) for(const damage of [0, 5, 11, 40, 90, 200]){
        for(const featIds of [[], [84], [124, 95], [206, 225]]){
          const c = creature({ isPC, con, hitPoints: base, currentHitPoints: base - damage, classes: level ? [cls(0, level, 10)] : [], featIds: [...featIds] });
          const quick = c.stats.isAliveBeforeFeats();
          if(quick) expect(c.getHP()).toBeGreaterThan(0);
          if(!isPC && level && c.getHP() > 0){ alive++; if(quick) settled++; }
        }
      }
    }
    expect(settled).toBeGreaterThan(alive / 2);
  });
});
