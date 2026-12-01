/**
 * Menu text colours set in code follow the running game: KotOR blue / yellow, TSL teal / khaki.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const state: { GameKey: string } = { GameKey: 'KOTOR' };
jest.mock('@engine/runtime/GameState', () => ({ GameState: state }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { guiTextPalette, K1_TEXT_PALETTE, rgbArgs, TSL_TEXT_PALETTE } from '@engine/gui/guiTextPalette';

describe('guiTextPalette', () => {
  it('gives KotOR its standard blue and yellow highlight', () => {
    expect(guiTextPalette(GameEngineType.KOTOR)).toBe(K1_TEXT_PALETTE);
    expect(rgbArgs(K1_TEXT_PALETTE.standard)).toEqual([0, 0.658824, 0.980392]);
    expect(rgbArgs(K1_TEXT_PALETTE.highlight)).toEqual([0.980392, 1, 0]);
  });

  it('gives TSL its teal text and khaki highlight, never KotOR blue or yellow', () => {
    for (const key of [GameEngineType.TSL, 'TSL']) {
      const p = guiTextPalette(key);
      expect(p).toBe(TSL_TEXT_PALETTE);
      expect(rgbArgs(p.standard)).toEqual([0.1, 0.7, 0.55]);
      expect(rgbArgs(p.highlight)).toEqual([0.7, 0.7, 0.6]);
      expect(rgbArgs(p.selectBorder)).toEqual([0.05, 0.35, 0.27]);
      for (const c of [p.standard, p.highlight, p.selectBorder]) {
        expect(c).not.toEqual(K1_TEXT_PALETTE.standard);
        expect(c).not.toEqual(K1_TEXT_PALETTE.highlight);
      }
    }
  });

  it('follows the running game by default', () => {
    state.GameKey = GameEngineType.TSL;
    expect(guiTextPalette()).toBe(TSL_TEXT_PALETTE);
    state.GameKey = GameEngineType.KOTOR;
    expect(guiTextPalette()).toBe(K1_TEXT_PALETTE);
  });
});
