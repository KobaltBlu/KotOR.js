/**
 * @jest-environment node
 *
 * Keys typed into the debug menu (or any page element with focus) belong to
 * that element, not the game; held keys let go when focus leaves the game.
 */
import { describe, expect, it } from '@jest/globals';
import { isGameKeyTarget } from '@engine/controls/gameKeyTarget';
import { Keyboard } from '@engine/controls/Keyboard';

class FakeElement { ownerDocument: any; constructor(doc: any){ this.ownerDocument = doc; } }
(globalThis as any).Element = FakeElement;

const doc: any = {};
doc.body = new FakeElement(doc);
doc.documentElement = new FakeElement(doc);
const canvas = new FakeElement(doc) as unknown as Element;

describe('isGameKeyTarget', () => {
  it('gives the game keys typed with the canvas or the page focused', () => {
    expect(isGameKeyTarget(canvas, canvas)).toBe(true);
    expect(isGameKeyTarget(doc.body, canvas)).toBe(true);
    expect(isGameKeyTarget(doc.documentElement, canvas)).toBe(true);
    expect(isGameKeyTarget({} as EventTarget, canvas)).toBe(true); // the window
    expect(isGameKeyTarget(null, canvas)).toBe(true);
  });

  it('keeps keys typed into a field, button or slider of a page panel', () => {
    for(const control of [new FakeElement(doc), new FakeElement(doc), new FakeElement(doc)]){
      expect(isGameKeyTarget(control as unknown as Element, canvas)).toBe(false);
    }
  });
});

describe('Keyboard.releaseAll', () => {
  it('lets go of every held key', () => {
    const keyboard = new Keyboard();
    const key = (code: string) => ({ code, preventDefault(){} }) as unknown as KeyboardEvent;
    keyboard.onKeyDown(key('KeyW'));
    keyboard.onKeyDown(key('Space'));
    expect(keyboard.action.KeyW!.down).toBe(true);
    keyboard.releaseAll();
    expect(keyboard.action.KeyW!.down).toBe(false);
    expect(keyboard.action.Space!.down).toBe(false);
  });
});
