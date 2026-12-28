/**
 * The shared parts of the menus: text cut to its box, switched-off controls,
 * scroll bars, the arrow pulse and tiled fills.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameKey: 'KOTOR', MenuManager: { pulseOpacity: 1 } } }));
jest.mock('@engine/controls', () => ({ Mouse: {}, KeyMapper: { Actions: {} } }));
jest.mock('@engine/loaders', () => ({ TextureLoader: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GUIControlAlignment } from '@core/enums/gui/GUIControlAlignment';
import { GameState } from '@engine/runtime/GameState';
import { GUIButton } from '@engine/gui/GUIButton';
import { GUIControl } from '@engine/gui/GUIControl';
import { GUILabel } from '@engine/gui/GUILabel';
import { GUIListBox } from '@engine/gui/GUIListBox';
import { advanceArrowPulse, arrowPulseAlpha } from '@engine/gui/arrowPulse';
import { chromeWorldQuadsFromRings, tileFillQuads } from '@engine/gui/chromeGeometry';
import { oversizedScrollValue } from '@engine/gui/scrollBarThumb';
import { visibleTextLines } from '@engine/gui/textOverflow';
import { GpuGUIDrawList } from '@engine/render/gpu/GpuGUIDrawList';

const { VerticalTop: TOP, VerticalCenter: MIDDLE, VerticalBottom: BOTTOM } = GUIControlAlignment;

beforeEach(() => { (GameState as any).GameKey = GameEngineType.KOTOR; });

describe('text taller than its box', () => {
  it('is left alone when it fits', () => {
    expect(visibleTextLines(3, 16, 48, MIDDLE)).toBeNull();
  });

  it('loses whole lines from the top when centred or at the bottom', () => {
    // 80 pixels of text in 50: 15 over at each end, so one line goes.
    expect(visibleTextLines(5, 16, 50, MIDDLE)).toMatchObject({ first: 1, top: 1 });
    expect(visibleTextLines(5, 16, 50, BOTTOM)).toEqual({ first: 2, end: 5, top: 2 });
  });

  it('leaves out lines that would start below the box', () => {
    expect(visibleTextLines(6, 16, 40, TOP)).toEqual({ first: 0, end: 3, top: 0 });
  });

  it('always keeps one line', () => {
    expect(visibleTextLines(1, 16, 14, MIDDLE)).toEqual({ first: 0, end: 1, top: -1 });
  });
});

describe('the lines that are drawn', () => {
  it('are only those left in the box', () => {
    const quads = new Array(5).fill(0).map((_, i) => i * 10);
    const layout = {
      positions: new Float32Array(quads.flatMap((x) => [x, 0, x, -8, x + 8, -8, x + 8, 0])),
      uvs: new Float32Array(40),
      indices: new Uint16Array(quads.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((v) => i * 4 + v))),
    };
    const uniforms = { map: { value: { name: 'font' } }, diffuse: { value: { r: 1, g: 1, b: 1 } }, opacity: { value: 1 } };
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const draw = (lines?: { first: number; end: number }) => {
      const list = new GpuGUIDrawList();
      list.build({ children: [{ matrixWorld: { elements: identity }, userData: { guiText: { layout, lines, material: { uniforms } } } }] } as any, identity);
      return [list.vertexCount, list.vertices[0]];
    };
    expect(draw()).toEqual([30, 0]);
    expect(draw({ first: 2, end: 4 })).toEqual([12, 20]);
  });
});

describe('switched-off buttons and labels', () => {
  const make = (proto: object) => {
    const c = Object.create(proto) as any;
    Object.assign(c, {
      text: { material: {} }, defaultColor: { r: 0, g: 0.6, b: 0.9 },
      setTextColor: jest.fn(), applyChromeHoverState: jest.fn(),
    });
    return c;
  };

  it('change the colour of their text and take it back', () => {
    for(const proto of [GUIButton.prototype, GUILabel.prototype]){
      const c = make(proto);
      c.disableSelection = true;
      expect(c.setTextColor).toHaveBeenLastCalledWith(0, 0.33, 0.49);
      c.disableSelection = false;
      expect(c.setTextColor).toHaveBeenLastCalledWith(0, 0.6, 0.9);
    }
    (GameState as any).GameKey = GameEngineType.TSL;
    const c = make(GUIButton.prototype);
    c.disableSelection = true;
    expect(c.setTextColor).toHaveBeenLastCalledWith(0.13, 0.9, 0.7);
  });

  it('keep the colour a menu gives them afterwards', () => {
    const c = make(GUIButton.prototype);
    c.disableSelection = true;
    c.setTextColor.mockClear();
    c.disableSelection = true;
    expect(c.setTextColor).not.toHaveBeenCalled();
  });
});

describe('the height a text needs', () => {
  const height = (font: number, lines: number) => {
    const c = Object.create(GUIControl.prototype) as any;
    Object.assign(c, { text: { geometry: {} }, guiFont: { height: font, builtLines: new Array(lines) }, textSize: { y: font * lines }, getTextSize: () => {} });
    return c.getIdealHeight();
  };

  it('has a spare pixel for small fonts only', () => {
    expect(height(14, 2)).toBe(29);
    expect(height(16, 2)).toBe(32);
    expect(height(19, 20)).toBe(380);
  });
});

describe('scroll bars', () => {
  const shows = (more: object, maxValue: number) => {
    const list = Object.create(GUIListBox.prototype) as any;
    Object.assign(list, {
      hasScrollBar: true, scrollWrapper: { visible: false }, scrollbar: { maxValue, drawMode: false }, bitFlags: {},
      shouldScroll: () => false,
    });
    Object.assign(list.scrollbar, more);
    if('hideIdleScrollBar' in more) list.hideIdleScrollBar = true;
    list.refreshScrollbarVisibility();
    return list.scrollWrapper.visible;
  };

  it('stay with nothing to scroll, but for message boxes, replies and arrow-only bars', () => {
    expect(shows({}, 1)).toBe(true);
    expect(shows({ hideIdleScrollBar: true }, 1)).toBe(false);
    expect(shows({ hideIdleScrollBar: true }, 2)).toBe(true);
    expect(shows({ drawMode: true }, 1)).toBe(false);
    expect(shows({ drawMode: true }, 2)).toBe(true);
  });

  it('measure one tall item in pixels', () => {
    expect([1, 2, 3, 4, 5].map((at) => oversizedScrollValue(at, 5, 101))).toEqual([0, 25, 50, 75, 101]);
    expect(oversizedScrollValue(1, 1, 101)).toBe(0);
  });

  it('fade their arrows between a fifth and full, three quarters of a second each way', () => {
    const seen: number[] = [];
    for(let i = 0; i < 300; i++){
      advanceArrowPulse(0.01);
      seen.push(arrowPulseAlpha());
    }
    const lowest = seen.indexOf(Math.min(...seen.slice(100, 250)), 100);
    const highest = seen.indexOf(Math.max(...seen.slice(lowest)), lowest);
    expect(seen[lowest]).toBeCloseTo(0.2, 1);
    expect(seen[highest]).toBeCloseTo(1, 1);
    expect(Math.abs((highest - lowest) - 75)).toBeLessThanOrEqual(2);
  });
});

describe('tiled fills', () => {
  const fills = (width: number, height: number) =>
    tileFillQuads(chromeWorldQuadsFromRings(width, height, 0), 256, 256).filter((q) => q.region === 2);

  it('repeat the picture as often as it fits, spread over the whole', () => {
    expect(fills(530, 84).map((q) => [q.minX, q.maxX, q.minY, q.maxY])).toEqual([[-265, 0, -42, 42], [0, 265, -42, 42]]);
    const wide = fills(770, 84);
    expect(wide.map((q) => q.maxX - q.minX)).toEqual([257, 257, 256]);
  });

  it('stretch a picture that does not fit twice', () => {
    expect(fills(389, 87)).toHaveLength(1);
  });
});
