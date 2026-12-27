/**
 * Defense, Force power difficulty and saving throws, by game.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockState: any = { GameKey: 'KOTOR', SWRuleSet: { racialTypeCount: 26 }, PartyManager: {} };
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockState }));

import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import { WeaponWield } from '@core/enums/combat/WeaponWield';
import { GameEffectType as T } from '@core/enums/effects/GameEffectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { Dice } from '@core/utility/Dice';
import { DefensePart } from '@engine/combat/combatLog';
import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { createTestRuntimeContext } from '@engine/runtime/context';

const DODGE = 0, NATURAL = 1, ARMOUR = 2, SHIELD = 3, DEFLECTION = 4;
const ANY = 0x4007, SCRIPTED = 0x2007;

type Limits = { race?: number; alignment?: number; damage?: number };
const effect = (type: T, kind: number, amount: number, { race = 26, alignment = 0, damage = ANY }: Limits = {}): any => {
  const ints = [kind, amount, race, 0, alignment, damage];
  return { type, getInt: (i: number) => ints[i] ?? 0 };
};
const up = (kind: number, amount: number, limits = {}) => effect(T.EffectACIncrease, kind, amount, limits);
const down = (kind: number, amount: number, limits = {}) => effect(T.EffectACDecrease, kind, amount, limits);

function creature(over: any = {}): any {
  const host: any = {
    classes: [], effects: [], equipment: {}, naturalAC: 0, feats: [], dex: 14, wis: 14, goodEvil: 50, race: 6,
    seen: true, invisible: false, debilitated: false, room: { forceRating: 0 },
    getAppearance: (): undefined => undefined, getDEX(){ return this.dex; }, getWIS(){ return this.wis; }, getCHA: () => 10, getCON: () => 10,
    getTotalClassLevel: () => 5, isDebilitated(){ return this.debilitated; }, getGoodEvil(){ return this.goodEvil; },
    getHasFeat(id: number){ return this.feats.includes(id); }, getHasSpell: () => false,
    isInvisibleToObserver(){ return this.invisible; }, hasSeenObject(){ return this.seen; },
    ...over,
  };
  host.stats = new CreatureStatsService(host, createTestRuntimeContext({ getSWRuleSet: (): undefined => undefined } as any));
  return host;
}
const attacker = creature();
/** 10 plus 2 for Dexterity. */
const BASE = 12;
const sheet = (over: any) => creature(over).stats.getAC() - BASE;
const against = (over: any, touch = false, damage = 4, by: any = attacker) =>
  creature(over).stats.getArmorClassVersus(by, touch, damage) - BASE;
const games: Array<[string, GameEngineType]> = [['K1', GameEngineType.KOTOR], ['TSL', GameEngineType.TSL]];

beforeEach(() => { mockState.GameKey = GameEngineType.KOTOR; });

describe.each(games)('Defense in %s', (_name, key) => {
  beforeEach(() => { mockState.GameKey = key; });

  it('adds dodge up to 10, after penalties', () => {
    expect(sheet({ effects: [up(DODGE, 4), up(DODGE, 3)] })).toBe(7);
    expect(sheet({ effects: [up(DODGE, 8), up(DODGE, 6)] })).toBe(10);
    expect(against({ effects: [up(DODGE, 8), up(DODGE, 6)] })).toBe(10);
    expect(sheet({ effects: [up(DODGE, 8), up(DODGE, 6), down(DODGE, 5)] })).toBe(9);
    expect(sheet({ effects: [down(DODGE, 4), down(DODGE, 2)] })).toBe(-6);
  });

  it.each([['natural', NATURAL], ['armour', ARMOUR], ['shield', SHIELD]])('takes the highest %s bonus less the highest penalty', (_kind, kind) => {
    const effects = [up(kind, 2), up(kind, 5), down(kind, 1), down(kind, 3)];
    expect(sheet({ effects })).toBe(2);
    expect(against({ effects })).toBe(2);
    expect(sheet({ effects: [down(kind, 3)] })).toBe(-3);
  });

  it('counts deflection penalties on the character screen but not against an attack', () => {
    const effects = [up(DEFLECTION, 4), down(DEFLECTION, 3)];
    expect(sheet({ effects })).toBe(1);
    expect(against({ effects })).toBe(4);
  });

  it('leaves dodge and Dexterity out against an attacker the defender has not seen', () => {
    const effects = [up(DODGE, 4), up(NATURAL, 2)];
    expect(against({ effects })).toBe(6);
    expect(against({ effects, seen: false })).toBe(0);
    expect(against({ effects, invisible: true })).toBe(0);
    expect(against({ dex: 6, invisible: true })).toBe(-4);
  });

  it('keeps armour and shield bonuses, not their penalties, against a touch attack', () => {
    expect(against({ effects: [up(ARMOUR, 2), up(SHIELD, 1), down(ARMOUR, 1)] }, true)).toBe(3);
  });

  it('leaves natural Defense and armour out of a touch attack, and keeps dodge', () => {
    const over = { naturalAC: 3, effects: [up(DODGE, 1), up(NATURAL, 2)], equipment: { ARMOR: { baseItem: { baseAC: 6, dexBonus: 3 } } } };
    expect(against(over)).toBe(12);
    expect(against(over, true)).toBe(1);
  });

  it('counts a bonus against one race or alignment only for attacks from it', () => {
    const effects = [up(DODGE, 2, { race: 5 }), up(DODGE, 1, { alignment: 3 })];
    expect(sheet({ effects })).toBe(0);
    expect(against({ effects })).toBe(0);
    expect(against({ effects }, false, 4, creature({ race: 5 }))).toBe(2);
    expect(against({ effects }, false, 4, creature({ goodEvil: 10 }))).toBe(1);
  });

  it('counts bonuses from scripts once', () => {
    expect(against({ effects: [up(DODGE, 4, { damage: SCRIPTED })] })).toBe(4);
  });

  it.each([
    ['a one-handed blade', { RIGHTHAND: WeaponWield.ONE_HANDED_SWORD }, 3],
    ['a pistol', { RIGHTHAND: WeaponWield.BLASTER_PISTOL }, 3],
    ['a stun baton', { RIGHTHAND: WeaponWield.STUN_BATON }, 0],
    ['a rifle', { RIGHTHAND: WeaponWield.BLASTER_RIFLE }, 0],
    ['two blades', { RIGHTHAND: WeaponWield.ONE_HANDED_SWORD, LEFTHAND: WeaponWield.ONE_HANDED_SWORD }, 0],
    ['empty hands', {}, key === GameEngineType.TSL ? 3 : 0],
  ])('gives the dueling bonus with %s: %s', (_what, hands, bonus) => {
    const equipment = Object.fromEntries(Object.entries(hands as Record<string, number>).map(([slot, wield]) => [slot, { getWeaponWield: () => wield }]));
    expect(sheet({ equipment, feats: [CombatFeatType.MASTER_DUELING] })).toBe(bonus);
  });

  describe('what the log is told', () => {
    const { ARMOR, DEXTERITY, CLASS, NATURAL: NATURE, EFFECTS, FEAT, DEBILITATED } = DefensePart;
    const explain = (over: any) => {
      const parts: any[] = [];
      const total = creature(over).stats.getArmorClassVersus(attacker, false, 4, parts);
      return { total, parts: Object.fromEntries(parts), sum: 10 + parts.reduce((sum, [, amount]) => sum + amount, 0) };
    };
    const over = {
      naturalAC: 3, classes: [{ getACBonus: () => 4 }], feats: [CombatFeatType.DUELING],
      equipment: { ARMOR: { baseItem: { baseAC: 6, dexBonus: 8 } }, RIGHTHAND: { isLightsaber: () => false, getWeaponWield: () => WeaponWield.BLASTER_PISTOL } },
      effects: [up(ARMOUR, 2), up(NATURAL, 1), up(DODGE, 2), up(DEFLECTION, 3)],
    };

    it('names every piece of the total', () => {
      const { total, parts, sum } = explain(over);
      expect(parts).toEqual({ [ARMOR]: 8, [DEXTERITY]: 2, [CLASS]: 4, [NATURE]: 4, [EFFECTS]: 5, [FEAT]: 1, [DEBILITATED]: 0 });
      expect(sum).toBe(total);
    });

    it('shows what being helpless or caught unseen costs', () => {
      const helpless = explain({ ...over, debilitated: true });
      expect(helpless.parts).toMatchObject({ [DEXTERITY]: 0, [DEBILITATED]: -4 });
      expect(helpless.sum).toBe(helpless.total);
      const unseen = explain({ ...over, seen: false });
      expect(unseen.parts).toMatchObject({ [DEXTERITY]: 0, [EFFECTS]: 3 });
      expect(unseen.sum).toBe(unseen.total);
    });

    it('counts a shield bonus without naming it', () => {
      const { total, sum } = explain({ ...over, effects: [up(SHIELD, 2)] });
      expect(total - sum).toBe(2);
    });
  });
});

describe('a dodge bonus limited to one kind of damage', () => {
  // The limit of 2 is compared with damage type 1 in both games.
  it('is left to the attack in TSL', () => {
    mockState.GameKey = GameEngineType.TSL;
    const effects = [up(DODGE, 3, { damage: 2 })];
    expect(sheet({ effects })).toBe(0);
    expect(against({ effects }, false, 1)).toBe(3);
    expect(against({ effects }, false, 4)).toBe(0);
  });
});

describe('Force power difficulty', () => {
  // 5, the level and the Wisdom modifier.
  const dc = (feats: number[], power = -1) => creature({ feats }).stats.getSpellSaveDC(power) - 12;
  const { FORCE_FOCUS, FORCE_FOCUS_ADVANCED, FORCE_FOCUS_MASTERY } = CombatFeatType;

  it('uses each game\'s Force Focus bonuses', () => {
    const all = () => [[], [FORCE_FOCUS], [FORCE_FOCUS, FORCE_FOCUS_ADVANCED], [FORCE_FOCUS, FORCE_FOCUS_ADVANCED, FORCE_FOCUS_MASTERY]].map((f) => dc(f));
    expect(all()).toEqual([0, 1, 2, 4]);
    mockState.GameKey = GameEngineType.TSL;
    expect(all()).toEqual([0, 2, 3, 4]);
  });

  it('makes Force Scream harder to resist in TSL', () => {
    expect(dc([], 160)).toBe(0);
    mockState.GameKey = GameEngineType.TSL;
    expect([158, 159, 160, 161, 162].map((power) => dc([], power))).toEqual([0, 5, 5, 5, 0]);
  });
});

describe('saving throws in a room strong in the Force', () => {
  const saves = (over: any) => {
    const roll = jest.spyOn(Dice, 'roll').mockReturnValue(10);
    // Wisdom 14 gives 2, so a roll of 10 reaches 12.
    const c = creature({ room: { forceRating: 4 }, ...over });
    let dc = 0;
    while(c.stats.willSave(dc + 1) === 1) dc++;
    roll.mockRestore();
    return dc - 12;
  };

  it('helps the light side and hinders the dark side in TSL only', () => {
    const all = () => [60, 59, 41, 40].map((goodEvil) => saves({ goodEvil }));
    expect(all()).toEqual([0, 0, 0, 0]);
    mockState.GameKey = GameEngineType.TSL;
    expect(all()).toEqual([4, 0, 0, -4]);
  });
});

describe('TSL lightsaber forms', () => {
  const saber = { isLightsaber: () => true, getWeaponWield: () => WeaponWield.ONE_HANDED_SWORD };
  const sword = { ...saber, isLightsaber: () => false };
  const other = creature();
  const withForm = (currentForm: number, by: any, over: any = {}) =>
    against({ currentForm, equipment: { RIGHTHAND: saber }, combatData: { lastAttackTarget: attacker }, ...over }, false, 4, by);
  beforeEach(() => { mockState.GameKey = GameEngineType.TSL; });

  it.each([
    ['Shii-Cho', 258, 0, 3], ['Makashi', 259, 0, 0], ['Soresu', 260, 2, 0], ['Ataru', 261, 3, -2],
    ['Shien', 262, -5, 0], ['Niman', 263, 1, 1], ['Juyo', 264, -2, -4],
  ])('%s changes Defense against the target and against others', (_name, form, target, others) => {
    expect(withForm(form, attacker)).toBe(target);
    expect(withForm(form, attacker, { combatData: { lastAttemptedAttackTarget: attacker } })).toBe(target);
    expect(withForm(form, other)).toBe(others);
  });

  it('need a lightsaber in the main hand', () => {
    expect(withForm(263, attacker, { equipment: { RIGHTHAND: sword } })).toBe(0);
    expect(withForm(263, attacker, { equipment: { RIGHTHAND: sword, LEFTHAND: saber } })).toBe(0);
  });

  it('are not on the character screen, and K1 has none', () => {
    const jedi = creature({ currentForm: 263, equipment: { RIGHTHAND: saber }, getHasSpell: () => false });
    expect(jedi.stats.getDisplayedAC()).toBe(BASE);
    mockState.GameKey = GameEngineType.KOTOR;
    expect(withForm(263, attacker)).toBe(0);
  });
});

describe('TSL Battle Precognition', () => {
  const seer = (over: any = {}) => creature({ wis: 18, getHasSpell: (id: number) => id === 179, ...over });
  const total = (over: any = {}) => [seer(over).stats.getDisplayedAC(), seer(over).stats.getArmorClassVersus(attacker)];
  beforeEach(() => { mockState.GameKey = GameEngineType.TSL; });

  it('adds the Wisdom modifier without armour, or in a robe', () => {
    expect(total()).toEqual([BASE + 4, BASE + 4]);
    expect(total({ equipment: { ARMOR: { baseItem: { baseAC: 0, dexBonus: 8 } } } })).toEqual([BASE + 4, BASE + 4]);
    expect(total({ equipment: { ARMOR: { baseItem: { baseAC: 6, dexBonus: 8 } } } })).toEqual([BASE + 6, BASE + 6]);
    expect(seer().stats.getAC()).toBe(BASE);
  });

  it('counts as an effect in the log, like a lightsaber form', () => {
    const parts: any[] = [];
    const jedi = seer({ currentForm: 263, equipment: { RIGHTHAND: { isLightsaber: () => true, getWeaponWield: () => WeaponWield.ONE_HANDED_SWORD } } });
    const total = jedi.stats.getArmorClassVersus(attacker, false, 4, parts);
    expect(Object.fromEntries(parts)[DefensePart.EFFECTS]).toBe(5);
    expect(10 + parts.reduce((sum, [, amount]) => sum + amount, 0)).toBe(total);
  });

  it('never lowers Defense, and K1 has no such power', () => {
    expect(total({ wis: 6 })).toEqual([BASE, BASE]);
    mockState.GameKey = GameEngineType.KOTOR;
    expect(total()).toEqual([BASE, BASE]);
  });
});

describe('saving throw totals', () => {
  it('add the creature\'s own bonus once, whatever its sign', () => {
    const c = creature({ fortbonus: 4, refbonus: -1, willbonus: 3 });
    expect([c.stats.getFortitudeSave(), c.stats.getReflexSave(), c.stats.getWillSave()]).toEqual([4, 1, 5]);
  });
});
