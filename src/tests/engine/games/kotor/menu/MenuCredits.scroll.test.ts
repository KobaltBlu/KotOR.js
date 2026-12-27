/**
 * The credits fade their sections one at a time and scroll only the last,
 * a pixel at a time over about five minutes.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GUIListBox } from '@engine/gui/GUIListBox';
import { MenuCredits } from '@engine/games/kotor/menu/MenuCredits';

const FONT = 16;

/** A list 400 high that lays its one text out a line at a time. */
function creditsList(){
  const lb = Object.create(GUIListBox.prototype) as any;
  Object.assign(lb, {
    extent: { width: 358, height: 400 }, padding: 0, scrollPosition: 1, topVisibleIndex: 0, pageCount: 1,
    bitFlags: { layoutDirty: true, noSelectMode: true }, children: [], texts: [] as string[],
    getViewportInnerHeight: () => 400, getViewportWidth: () => 358, getFontHeight: () => FONT,
    getItemHeight: () => lb.texts[lb.texts.length - 1].split('\n').length * FONT,
    placeItem: jest.fn(), updateScrollbarVisibility(){}, calculateBox(){}, markListRttDirty(){}, restoreSavedExtentsToChildren(){}, invalidateHeightCache(){},
    show(){},
    setItem(text: string){
      this.texts.push(text);
      this.children = [{ widget: { visible: true } }];
      this.scrollPosition = 1;
      this.bitFlags.layoutDirty = true;
    },
  });
  return lb;
}

describe('credits scroll', () => {
  const strings: Record<number, string> = { 1: 'Director', 2: 'Artists', 3: Array.from({ length: 100 }, (_, i) => 'Drone ' + i).join('\n') };

  function lastSection(){
    (GameState as any).TLKManager = { GetStringById: (id: number) => ({ Value: strings[id] }) };
    const menu = new MenuCredits() as any;
    menu.LB_CREDITS = creditsList();
    menu.sectionStrRefs = [1, 2, 3];
    menu.setNextText();
    menu.setNextText();
    menu.setNextText();
    return menu;
  }

  it('scrolls the last section alone, starting and ending on an empty list', () => {
    const lines = lastSection().LB_CREDITS.texts.pop().split('\n');
    const named = lines.filter((line: string) => line.trim());
    expect(named).toHaveLength(100);
    expect(named[0]).toBe('Drone 0');
    expect(lines.indexOf('Drone 0') * FONT).toBeGreaterThanOrEqual(400);
    expect((lines.length - 1 - lines.indexOf('Drone 99')) * FONT).toBeGreaterThanOrEqual(400);
  });

  it('moves one pixel each step, 305 seconds for the height of the text', () => {
    const menu = lastSection();
    const lb = menu.LB_CREDITS;
    menu.updateScrolling(1);
    expect(menu.scrollInterval).toBe(0);
    lb.organizeControls();
    const height = lb.itemHeight;
    expect(height).toBe((100 + 52) * FONT);
    expect(lb.maxScroll).toBe(height - 400);

    lb.placeItem.mockClear();
    menu.updateScrolling(305 / height * 3.5);
    expect(lb.placeItem.mock.calls.map((call: any[]) => call[1])).toEqual([-1, -2, -3]);
  });
});
