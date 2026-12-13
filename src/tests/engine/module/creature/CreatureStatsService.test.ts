/**
 * Lightweight CreatureStatsService unit coverage.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { createTestRuntimeContext } from '@engine/runtime/context';

describe('CreatureStatsService', () => {
  it('getSTR / getDEX round-trip raw ability scores when bonuses are skipped', () => {
    const host = {
      str: 14,
      dex: 12,
      equipment: {},
    };
    const service = new CreatureStatsService(host as any, createTestRuntimeContext());

    expect(service.getSTR(false)).toBe(14);
    expect(service.getDEX(false)).toBe(12);

    host.str = 18;
    host.dex = 8;
    expect(service.getSTR(false)).toBe(18);
    expect(service.getDEX(false)).toBe(8);
  });

  it('getEffectiveLevel reads the level from experience, ignoring the unreachable last row', () => {
    const host = { xp: 0, getXP(){ return this.xp; } };
    const expList = [0, 1000, 3000, 6000, 10000, 15000, 21000, 28000, 36000, 4294967295];
    const service = new CreatureStatsService(host as any, createTestRuntimeContext({
      getSWRuleSet: () => ({ expTable: { expList } }),
    }));

    expect(service.getEffectiveLevel()).toBe(1);
    host.xp = 999;
    expect(service.getEffectiveLevel()).toBe(1);
    host.xp = 1000;
    expect(service.getEffectiveLevel()).toBe(2);
    host.xp = 35135;
    expect(service.getEffectiveLevel()).toBe(8);
  });

  it('getForceItemMask reads baseitems ItemType: armor and lightsabers count, robes do not', () => {
    // Row ids differ from ItemType: the Jedi robe is row 35 but ItemType 38.
    const item = (baseItemId: number, itemType: number) => ({ baseItemId, baseItem: { itemType } });
    const host: any = { equipment: { ARMOR: item(35, 38) } };
    const service = new CreatureStatsService(host, createTestRuntimeContext());
    expect(service.getForceItemMask()).toBe(0);

    host.equipment = { ARMOR: item(38, 31) };
    expect(service.getForceItemMask()).toBe(0x01);
    host.equipment = { ARMOR: item(43, 36) };
    expect(service.getForceItemMask()).toBe(0x20);
    host.equipment = { ARMOR: item(41, 34), RIGHTHAND: item(8, 41) };
    expect(service.getForceItemMask()).toBe(0x08 | 0x40);
  });
});
