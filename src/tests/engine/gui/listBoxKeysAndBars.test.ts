/**
 * List boxes under the keys, their scroll bars, and progress bars.
 * @jest-environment node
 */
import { beforeEach, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GUIControlType } from '@core/enums/gui/GUIControlType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GUIListBox } from '@engine/gui/GUIListBox';
import { GUIProgressBar } from '@engine/gui/GUIProgressBar';
import { Mouse } from '@engine/controls/Mouse';
import { GUIScrollBar, ScrollBarHit } from '@engine/gui/GUIScrollBar';
import { createGuiControlStruct } from '@engine/gui/guiControlSchema';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;
const menu = { width: 640, height: 480, scale: 1, gameStringParse: (s: string) => s } as any;
const play = jest.fn();
const stopMenuRepeat = jest.fn();

beforeEach(() => {
  gs.TLKManager = { TLKStrings: [] };
  gs.guiAudioEmitter = { playSoundFireAndForget: play };
  gs.controls = { stopMenuRepeat };
  play.mockClear();
  stopMenuRepeat.mockClear();
});

const bar = (drawMode = 0): any => {
  const struct = createGuiControlStruct({ type: GUIControlType.ScrollBar, width: 16, height: 200, includeTypeNests: true });
  struct.removeFieldByLabel('DRAWMODE');
  struct.addField(new GFFField(GFFDataType.INT, 'DRAWMODE', drawMode));
  return new GUIScrollBar(menu, struct, undefined as any, false);
};

it('a bar runs from arrow to arrow, and is silent on release', () => {
  const b = bar();
  b.border.dimension = 4;
  b.syncToListHeight(200);
  expect(b.extent.height).toBe(200 - 2 * b.arrowSize);
  expect(b.clickSound).toBe('');
});

it('draw mode 1 shows only the arrows that can be used', () => {
  const b = bar(1);
  b.setMaxValue(5);
  b.setVisibleValue(1);
  b.setCurValue(0);
  b.syncArrowVisibility();
  expect([b.thumb.visible, b.chrome.mesh.visible]).toEqual([false, false]);
  expect([b.upArrow.visible, b.downArrow.visible]).toEqual([false, true]);
});

it('a held bar waits off the pressed part and goes on when the pointer is back', () => {
  const b = bar();
  const scrollDown = jest.fn();
  b.list = { scrollDown };
  b.getPanelLocalMouse = () => ({ x: 0, y: 0 });
  let at = ScrollBarHit.DOWN_ARROW;
  b.hitCheckScrollbar = () => at;
  b.holdHit = at;
  b.holdRepeatTimer = 0;
  Mouse.leftDown = true;
  const hold = (hit: ScrollBarHit) => { at = hit; b.updateHoldRepeat(0.1); return scrollDown.mock.calls.length; };
  expect([ScrollBarHit.DOWN_ARROW, ScrollBarHit.MISS, ScrollBarHit.UP_ARROW, ScrollBarHit.DOWN_ARROW].map(hold)).toEqual([1, 1, 1, 2]);
  Mouse.leftDown = false;
});

const list = (noSelect: boolean, rows: number): any => {
  const lb = Object.create(GUIListBox.prototype) as any;
  Object.assign(lb, { children: Array.from({ length: rows }, () => ({})), bitFlags: { noSelectMode: noSelect, looping: true }, scrollSound: true, topVisibleIndex: 0, scrollPosition: 1 });
  lb.scrollUp = () => { lb.topVisibleIndex = Math.max(0, lb.topVisibleIndex - 1); };
  lb.scrollDown = () => { lb.topVisibleIndex = Math.min(rows - 1, lb.topVisibleIndex + 1); };
  return lb;
};

it('keys that move a description make a sound, unless the screen is a silent one', () => {
  const lb = list(true, 2);
  lb.directionalNavigate('up');
  expect(play).not.toHaveBeenCalled();
  lb.directionalNavigate('down');
  lb.directionalNavigate('down');
  expect(play.mock.calls).toEqual([['gui_scroll']]);
  lb.scrollSound = false;
  lb.directionalNavigate('up');
  expect(play).toHaveBeenCalledTimes(1);
});

it('going round the end of a list ends the key repeat', () => {
  const lb = list(false, 3);
  lb.shouldScroll = () => false;
  lb.setSelectedControl = (i: number) => { lb.selectionIndex = i; };
  lb.selectionIndex = 1;
  lb.directionalNavigate('down');
  expect(stopMenuRepeat).not.toHaveBeenCalled();
  lb.directionalNavigate('down');
  expect([lb.selectionIndex, stopMenuRepeat.mock.calls.length]).toEqual([0, 1]);
  lb.directionalNavigate('up');
  expect([lb.selectionIndex, stopMenuRepeat.mock.calls.length]).toEqual([2, 2]);
});

it('one long text counts its bar in pixels', () => {
  const lb = Object.create(GUIListBox.prototype) as any;
  const scrollbar = bar();
  Object.assign(lb, {
    bitFlags: { noSelectMode: true }, scrollbar, itemHeight: 250, padding: 0, pageCount: 1, scrollPosition: 1,
    children: [{ widget: {} }], getViewportInnerHeight: () => 100, getViewportWidth: () => 100, getPagesToScroll: () => 3, placeItem(){},
  });
  const at = (page: number) => { lb.scrollPosition = page; lb.organizeOversized(); return [scrollbar.currentValue, scrollbar.canScrollUp(), scrollbar.canScrollDown()]; };
  expect([at(1), at(2), at(3)]).toEqual([[0, false, true], [75, true, false], [150, true, false]]);
  expect([scrollbar.maxValue, scrollbar.visibleItemCount]).toEqual([151, 100]);
});

const progress = (edge: string): any => {
  const struct = createGuiControlStruct({ type: GUIControlType.Progress, width: 100, height: 10, includeTypeNests: true });
  struct.removeFieldByLabel('STARTFROMLEFT');
  const p = new GUIProgressBar(menu, struct, undefined as any, false) as any;
  p.progress.edge = edge;
  p.progress.dimension = 2;
  p.setMaxValue?.(100);
  p.maxValue = 100;
  p.buildProgressChrome();
  p.setProgress(50);
  return p;
};

it('a progress bar starts from the left unless it says otherwise, and frames its filled part', () => {
  const plain = progress('');
  expect(plain.startFromLeft).toBeTruthy();
  expect(plain.progressChrome.quads.length).toBe(1);
  const framed = progress('edge').progressChrome;
  expect(framed.quads.length).toBe(9);
  expect(Math.max(...framed.quads.map((q: any) => q.maxX)) - Math.min(...framed.quads.map((q: any) => q.minX))).toBe(50);
  expect([framed.mesh.scale.x, framed.material.uniforms.enableFrame.value]).toEqual([1, 1]);
});
