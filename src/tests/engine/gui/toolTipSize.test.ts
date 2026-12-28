/**
 * How big a tooltip is and where it goes.
 * @jest-environment node
 */
import { expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { MenuToolTip, toolTipSize, toolTipStart } from '@engine/games/kotor/menu/MenuToolTip';
import { MenuToolTip as TSLMenuToolTip } from '@engine/games/tsl/menu/MenuToolTip';

/** Ten pixels a letter, breaking anywhere. */
const font = (height: number): any => ({
  height, lineStep: height, builtLines: [],
  buildGeometry(_: unknown, text: string, _align: number, width: number){
    this.builtLines = new Array(Math.ceil(text.length / Math.max(1, Math.floor(width / 10))));
  },
});

it('is as narrow as its lines allow', () => {
  expect(toolTipSize(font(16), 'x'.repeat(12))).toEqual({ width: 128, height: 24 });
  // Two lines at 400 wide still fit in two at 300.
  expect(toolTipSize(font(16), 'x'.repeat(60))).toEqual({ width: 308, height: 40 });
  expect(toolTipSize(font(12), 'x'.repeat(12)).height).toBe(21);
});

it('stands off the mouse and stays inside the screen', () => {
  expect(toolTipStart(100, 50, 800)).toBe(115);
  expect(toolTipStart(740, 50, 800)).toBe(748);
});

it('uses the layout for the screen width', () => {
  const k1: any = Object.create(MenuToolTip.prototype);
  expect([1600, 1280, 1024, 800, 1920].map((w) => k1.layoutForWidth(w))).toEqual(['tooltip16x12', 'tooltip12x9', 'tooltip10x8', 'tooltip8x6', 'tooltip6x4']);
  expect((Object.create(TSLMenuToolTip.prototype) as any).layoutForWidth(1600)).toBe('tooltip8x6_p');
});
