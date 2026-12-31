/**
 * Scale Menus (GUI Options): on in TSL and off in K1 until the player picks.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const values = new Map<string, unknown>();
const Resize = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    MenuManager: { Resize: () => Resize() },
    iniConfig: {
      getProperty: (key: string) => values.get(key),
      setProperty: (key: string, value: unknown) => { values.set(key, value); },
    },
  },
}));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { INI_MENU_SCALING, getMenuScaling, setMenuScaling } from '@engine/gui/menuScalingOption';

const play = (game: GameEngineType) => { (GameState as any).GameKey = game; };

describe('scale menus setting', () => {
  beforeEach(() => { values.clear(); Resize.mockClear(); });

  it('follows the game while unset or unreadable', () => {
    for (const raw of [undefined, null, '', 'junk']) {
      values.set(INI_MENU_SCALING, raw);
      play(GameEngineType.TSL);
      expect(getMenuScaling()).toBe(true);
      play(GameEngineType.KOTOR);
      expect(getMenuScaling()).toBe(false);
    }
  });

  it('can be turned off in TSL and on in K1', () => {
    play(GameEngineType.TSL);
    setMenuScaling(false);
    expect(values.get(INI_MENU_SCALING)).toBe(0);
    expect(getMenuScaling()).toBe(false);
    play(GameEngineType.KOTOR);
    setMenuScaling(true);
    expect(values.get(INI_MENU_SCALING)).toBe(1);
    expect(getMenuScaling()).toBe(true);
    expect(Resize).toHaveBeenCalledTimes(2);
  });

  it('leaves the menus and the INI alone when nothing changes', () => {
    play(GameEngineType.TSL);
    setMenuScaling(true);
    expect(values.has(INI_MENU_SCALING)).toBe(false);
    expect(Resize).not.toHaveBeenCalled();
  });
});
