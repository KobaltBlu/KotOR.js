/**
 * TSL's text size steps with the screen width.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const view = { width: 1920 };
const pictures = new Set(['d2xfnt_d16x16b']);
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { getViewportWidth: () => view.width } }));
jest.mock('@engine/loaders/textureSize', () => ({ textureSize: async (name: string) => (pictures.has(name) ? { width: 1024, height: 1024 } : null) }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { finerFontPicture, fontPicture, screenTextScale, textScaleForWidth } from '@engine/gui/screenTextScale';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('screen text scale', () => {
  it.each([[800, 1], [1920, 1], [2045, 1], [2046, 1.5], [2560, 1.5], [3069, 1.5], [3070, 2], [3840, 2]])('%d wide: %d', (width, scale) => {
    expect(textScaleForWidth(width)).toBe(scale);
  });

  it('is always 1 in K1', () => {
    view.width = 3840;
    (GameState as any).GameKey = GameEngineType.KOTOR;
    expect(screenTextScale()).toBe(1);
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(screenTextScale()).toBe(2);
  });

  it('names the finer picture of each font that has one', () => {
    expect(finerFontPicture('dialogfont16x16', 1.5)).toBe('d2xfont16x16b');
    expect(finerFontPicture('fnt_d16x16b', 2)).toBe('d2xfnt_d16x16b');
    expect(finerFontPicture('fnt_d16x16b', 2.5)).toBe('d3xfnt_d16x16b');
    expect(finerFontPicture('fnt_d16x16b', 1)).toBeNull();
    // Its letters sit elsewhere on the picture.
    expect(finerFontPicture('dialogfont10x10', 2)).toBeNull();
    expect(finerFontPicture('fnt_console', 2)).toBeNull();
  });

  it('draws from the finer picture only when the game has the file', async () => {
    view.width = 2560;
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(fontPicture('fnt_d16x16b')).toBe('fnt_d16x16b');
    fontPicture('dialogfont16x16');
    await settle();
    expect(fontPicture('fnt_d16x16b')).toBe('d2xfnt_d16x16b');
    expect(fontPicture('dialogfont16x16')).toBe('dialogfont16x16');
  });
});
