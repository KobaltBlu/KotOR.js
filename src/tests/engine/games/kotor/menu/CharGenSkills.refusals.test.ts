/** A skill's plus says why it does nothing. */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockCap = jest.fn(() => 4);
const mockBlocked = jest.fn(() => false);
const mockClass = jest.fn(() => true);
jest.mock('@engine/rules/skillPoints', () => ({
  ...(jest.requireActual('@engine/rules/skillPoints') as object),
  getMaxSkillRank: () => mockCap(),
  isSkillBlockedForCreature: () => mockBlocked(),
  isClassSkill: () => mockClass(),
  getSkillPointCost: () => 1,
}));
jest.mock('@engine/world/tlkTokens', () => ({
  ...(jest.requireActual('@engine/world/tlkTokens') as object),
  formatTlkWithCustoms: (ref: number, customs: string[]) => `${ref}:${customs.join()}`,
}));

import { GameState } from '@engine/runtime/GameState';
import { CharGenSkills } from '@engine/games/kotor/menu/CharGenSkills';
import { SkillType } from '@core/enums/nwscript/SkillType';

let menu: any;
let ranks: number[];

beforeEach(() => {
  mockCap.mockReturnValue(4);
  mockBlocked.mockReturnValue(false);
  mockClass.mockReturnValue(true);
  ranks = [0, 0, 0, 0, 0, 0, 0, 0];
  (GameState as any).CharGenManager = {
    availSkillPoints: 5,
    getTempSkillRank: (i: number) => ranks[i],
    setTempSkillRank: (i: number, v: number) => { ranks[i] = v; },
  };
  menu = Object.create(CharGenSkills.prototype);
  menu.levelUpMode = true;
  menu.getCreature = () => ({ npcId: 3 });
  menu.skillLevel = () => 1;
  menu.updateButtonStates = (): void => {};
  menu.manager = { InGameConfirm: { fromStringRef: jest.fn(), fromString: jest.fn() } };
});

describe('skill plus button', () => {
  it('keeps Persuade to the main character', () => {
    menu.tryIncreaseSkill(SkillType.PERSUADE);
    expect(menu.manager.InGameConfirm.fromStringRef.mock.calls).toEqual([[42469]]);
    expect(ranks[SkillType.PERSUADE]).toBe(0);
  });

  it('refuses a droid a skill it cannot train, before counting points', () => {
    mockBlocked.mockReturnValue(true);
    (GameState as any).CharGenManager.availSkillPoints = 0;
    menu.tryIncreaseSkill(SkillType.STEALTH);
    expect(menu.manager.InGameConfirm.fromStringRef.mock.calls).toEqual([[42471]]);
  });

  it('asks for points before it mentions the limit', () => {
    ranks[SkillType.REPAIR] = 4;
    (GameState as any).CharGenManager.availSkillPoints = 0;
    menu.tryIncreaseSkill(SkillType.REPAIR);
    expect(menu.manager.InGameConfirm.fromStringRef.mock.calls).toEqual([[42464]]);
    expect(menu.manager.InGameConfirm.fromString).not.toHaveBeenCalled();
  });

  it.each([[true, 4, '42178:4'], [false, 2, '42179:2']])('names the limit (class skill: %s)', (own, cap, text) => {
    mockClass.mockReturnValue(own as boolean);
    mockCap.mockReturnValue(cap as number);
    ranks[SkillType.REPAIR] = cap as number;
    menu.tryIncreaseSkill(SkillType.REPAIR);
    expect(menu.manager.InGameConfirm.fromString.mock.calls).toEqual([[text]]);
    expect(ranks[SkillType.REPAIR]).toBe(cap);
  });
});
