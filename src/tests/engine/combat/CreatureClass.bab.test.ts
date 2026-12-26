/**
 * CreatureClass BAB/AC indexing — CLS_ATK / acbonus rows are level-1.
 * @jest-environment node
 */
import { describe, expect, test, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    SWRuleSet: { classes: [] as any[], attackBonusTables: new Map() },
    TwoDAManager: { datatables: new Map() },
  },
}));

import { CreatureClass } from '@engine/combat/CreatureClass';
import { SWAttackBonus } from '@engine/rules/SWAttackBonus';

describe('CreatureClass.getBaseAttackBonus', () => {
  test('indexes attackBonuses at level-1 and survives L20', () => {
    const cls = new CreatureClass();
    cls.attackBonuses = Array.from({ length: 20 }, (_, i) => {
      const row = new SWAttackBonus();
      row.bab = i + 1;
      return row;
    });

    cls.setLevel(1);
    expect(cls.getBaseAttackBonus()).toBe(1);

    cls.setLevel(20);
    expect(cls.getBaseAttackBonus()).toBe(20);
  });

  test('returns 0 when level is 0 or table row missing', () => {
    const cls = new CreatureClass();
    cls.attackBonuses = [];
    cls.setLevel(0);
    expect(cls.getBaseAttackBonus()).toBe(0);
    cls.setLevel(5);
    expect(cls.getBaseAttackBonus()).toBe(0);
  });

  test('getACBonus reads the row of the level itself', () => {
    const cls = new CreatureClass();
    cls.acbonuses = [2, 2, 2, 2, 2, 2, 4]; // acbonus.2da rows 0 to 6 for a K1 Jedi
    cls.setLevel(5);
    expect(cls.getACBonus()).toBe(2);
    cls.setLevel(6);
    expect(cls.getACBonus()).toBe(4);
    cls.setLevel(7);
    expect(cls.getACBonus()).toBe(0);
  });
});
