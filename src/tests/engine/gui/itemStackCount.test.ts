/**
 * An item row's stack count is a text box of its own in the bottom-right of
 * the icon, sized for its digits, so counts of any length stay on one line.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';
import { GUIControlAlignment } from '@core/enums/gui/GUIControlAlignment';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameKey: 'KOTOR' } }));
jest.mock('@engine/loaders', () => ({ TextureLoader: {} }));
jest.mock('@engine/loaders/textureSize', () => ({ textureSize: jest.fn() }));
jest.mock('@engine/gui/guiSpriteNode', () => ({ setGuiSpriteTexture: jest.fn() }));
jest.mock('@engine/gui/guiMatrix', () => ({ commitGuiTransform: jest.fn() }));

import { getStackCountLayout, getStackCountStyle, getStackCountText } from '@engine/gui/proto-item/protoItemVisuals';

const CENTRE_BOTTOM = GUIControlAlignment.HorizontalCenter | GUIControlAlignment.VerticalBottom;
const RIGHT_BOTTOM = GUIControlAlignment.HorizontalRight | GUIControlAlignment.VerticalBottom;

describe('getStackCountText', () => {
  it('shows nothing for a single item', () => {
    expect(getStackCountText(1)).toBe('');
    expect(getStackCountText(0)).toBe('');
  });

  it('shows the count for a stack', () => {
    expect(getStackCountText(2)).toBe('2');
    expect(getStackCountText(123)).toBe('123');
  });
});

describe('getStackCountLayout', () => {
  it('K1: 21x19 box in the corner of the 56 icon, centred', () => {
    expect(getStackCountLayout('10', false)).toEqual({ left: 35, top: 37, width: 21, height: 19, alignment: CENTRE_BOTTOM });
  });

  it('K1: doubles the width from three digits', () => {
    expect(getStackCountLayout('123', false)).toEqual({ left: 14, top: 37, width: 42, height: 19, alignment: CENTRE_BOTTOM });
  });

  it('TSL: centred box ending at the bottom of the 36 icon', () => {
    expect(getStackCountLayout('10', true)).toEqual({ left: 15, top: 17, width: 22, height: 20, alignment: CENTRE_BOTTOM });
  });

  it('TSL: wide right-aligned box from three digits so it never wraps', () => {
    expect(getStackCountLayout('860', true)).toEqual({ left: -19, top: 17, width: 56, height: 20, alignment: RIGHT_BOTTOM });
  });

  it('every box is wide enough for three 16px glyphs only when it needs to be', () => {
    for(const isTsl of [false, true]){
      expect(getStackCountLayout('999', isTsl).width).toBeGreaterThanOrEqual(42);
      expect(getStackCountLayout('99', isTsl).width).toBeLessThan(25);
    }
  });
});

describe('getStackCountStyle', () => {
  it('K1: fnt_d16x16 in blue', () => {
    expect(getStackCountStyle(false)).toEqual({ font: 'fnt_d16x16', color: { x: 0, y: 0.66, z: 0.98 } });
  });

  it('TSL: fnt_d16x16 in green', () => {
    expect(getStackCountStyle(true)).toEqual({ font: 'fnt_d16x16', color: { x: 0.1, y: 0.7, z: 0.55 } });
  });
});

describe('GUIInventoryItem wiring', () => {
  const src = fs.readFileSync(srcPath('engine', 'gui', 'proto-item', 'GUIInventoryItem.ts'), 'utf8');

  it('draws no count inside the icon button', () => {
    expect(src).toMatch(/this\.buttonIcon\.setText\(''\)/);
    expect(src).not.toMatch(/buttonIcon\?*\.setText\(stackSize/);
  });

  it('lays the count out in its own label when the row is built and when the stack changes', () => {
    expect(src).toMatch(/this\.buildStackCountLabel\(\);/);
    expect(src).toMatch(/this\.layoutStackCount\(getStackCountText\(stackSize\)\);/);
    expect(src).toMatch(/new GUILabel\(this\.menu, control, this, this\.scale\)/);
  });

  it("uses the count's own font and colour, not the row's", () => {
    expect(src).toMatch(/font: style\.font/);
    expect(src).toMatch(/color: style\.color/);
  });
});
