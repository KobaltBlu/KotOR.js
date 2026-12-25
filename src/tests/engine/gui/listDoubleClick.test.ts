/**
 * Lists that take clicks select a row on the first click and run its action
 * (use, buy, load...) on a double click. Lists that follow the cursor act on a
 * single click instead.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/gui/GUIControl', () => ({ GUIControl: class { disableSelection = false; } }));
jest.mock('@engine/loaders', () => ({ TextureLoader: {} }));

import { GUIListBox } from '@engine/gui/GUIListBox';
import { GUIControl } from '@engine/gui/GUIControl';
import { DOUBLE_TAP_SLOP, Mouse } from '@engine/controls/Mouse';

function list(takesClicks: boolean){
  const lb = Object.create(GUIListBox.prototype) as any;
  lb.children = [0, 1, 2].map((i) => Object.assign(Object.create(GUIControl.prototype), { node: `row${i}`, selected: false }));
  lb.selectionIndex = -1;
  lb.bitFlags = {};
  lb.protoClickSelects = takesClicks;
  lb.organizeControls = () => {};
  lb.markListRttDirty = () => {};
  lb.onClicked = jest.fn();
  lb.onActivated = jest.fn();
  return lb;
}

/** Press and release on a row at `time`. */
function click(lb: any, row: number, x: number, y: number, time: number){
  Mouse.registerPress(x, y, undefined, time);
  lb.clickRow(lb.children[row]);
  Mouse.doubleClick = false;
}

let clock = 0;
beforeEach(() => {
  // Far enough apart that one test's last click never pairs with the next.
  clock += 10000;
});

describe('double click', () => {
  it('is a second press within half a second and four pixels', () => {
    Mouse.registerPress(100, 100, undefined, clock);
    expect(Mouse.doubleClick).toBe(false);
    Mouse.registerPress(104, 96, undefined, clock + 500);
    expect(Mouse.doubleClick).toBe(true);
  });

  it('is not one when too slow or too far', () => {
    Mouse.registerPress(100, 100, undefined, clock);
    Mouse.registerPress(100, 100, undefined, clock + 501);
    expect(Mouse.doubleClick).toBe(false);
    Mouse.registerPress(105, 100, undefined, clock + 600);
    expect(Mouse.doubleClick).toBe(false);
  });

  it('starts over on the third press', () => {
    for(let i = 0; i < 3; i++) Mouse.registerPress(100, 100, undefined, clock + i * 100);
    expect(Mouse.doubleClick).toBe(false);
    Mouse.registerPress(100, 100, undefined, clock + 300);
    expect(Mouse.doubleClick).toBe(true);
  });

  it('gives fingers more room', () => {
    Mouse.registerPress(100, 100, DOUBLE_TAP_SLOP, clock);
    Mouse.registerPress(120, 85, DOUBLE_TAP_SLOP, clock + 200);
    expect(Mouse.doubleClick).toBe(true);
  });
});

describe('a list that takes clicks', () => {
  it('selects on the first click and acts on the second', () => {
    const lb = list(true);
    click(lb, 1, 50, 50, clock);
    expect(lb.selectionIndex).toBe(1);
    expect(lb.onActivated).not.toHaveBeenCalled();
    click(lb, 1, 50, 50, clock + 200);
    expect(lb.onActivated).toHaveBeenCalledTimes(1);
    expect(lb.onActivated).toHaveBeenCalledWith('row1', lb.children[1], 1);
  });

  it('does not act on two clicks on different rows', () => {
    const lb = list(true);
    click(lb, 0, 50, 50, clock);
    click(lb, 1, 50, 90, clock + 200);
    expect(lb.selectionIndex).toBe(1);
    expect(lb.onActivated).not.toHaveBeenCalled();
  });

  it('does not act when code selects a row during a double click', () => {
    const lb = list(true);
    Mouse.doubleClick = true;
    lb.select(lb.children[0]);
    Mouse.doubleClick = false;
    expect(lb.selectionIndex).toBe(0);
    expect(lb.onActivated).not.toHaveBeenCalled();
  });
});

describe('a list that follows the cursor', () => {
  it('picks on every single click', () => {
    const lb = list(false);
    click(lb, 2, 50, 50, clock);
    expect(lb.onClicked).toHaveBeenCalledTimes(1);
    click(lb, 2, 50, 50, clock + 200);
    expect(lb.onActivated).not.toHaveBeenCalled();
  });
});
