/**
 * The limit of 18 belongs to character creation: the point from a level-up can
 * raise an attribute that is already 18 or more.
 */
import { describe, expect, it } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { CharGenAbilities } from '@engine/games/kotor/menu/CharGenAbilities';
import { CharGenAttribute } from '@core/enums/chargen/CharGenAttribute';

const menuFor = (levelUpMode: boolean): any => {
  const menu: any = Object.create(CharGenAbilities.prototype);
  menu.levelUpMode = levelUpMode;
  menu.levelUpPick = -1;
  menu.creature = { str: 18, dex: 12, con: 12, wis: 12, int: 12, cha: 12 };
  menu.updateButtonStates = (): void => {};
  return menu;
};

describe('CharGenAbilities plus button', () => {
  it('raises an attribute of 18 at level-up, once', () => {
    const menu = menuFor(true);
    menu.tryIncrease(CharGenAttribute.STR);
    expect(menu.getScore(CharGenAttribute.STR)).toBe(19);
    menu.tryIncrease(CharGenAttribute.STR);
    menu.tryIncrease(CharGenAttribute.DEX);
    expect(menu.getScore(CharGenAttribute.STR)).toBe(19);
    expect(menu.getScore(CharGenAttribute.DEX)).toBe(12);
  });

  it('stops at 18 during character creation', () => {
    (GameState as any).CharGenManager = { str: 18, availPoints: 10 };
    const menu = menuFor(false);
    menu.tryIncrease(CharGenAttribute.STR);
    expect(GameState.CharGenManager.str).toBe(18);
    expect(GameState.CharGenManager.availPoints).toBe(10);
  });
});
