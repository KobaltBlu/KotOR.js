import { beforeEach, describe, expect, it } from '@jest/globals';
import { ArrivalWait } from '@engine/multiplayer/game/ArrivalWait';
import { GameState } from '@engine/runtime/GameState';

const box = {
  shown: '', onOk: () => {},
  isVisible: () => !!box.shown,
  fromString: (text: string) => { box.shown = text; },
  close: () => { box.shown = ''; },
  press: () => { box.onOk(); box.close(); },
};
let now: number;
let wait: ArrivalWait<string>;
/** One frame of the game: what is told, once the host has been asked or not. */
const frame = (area: string, late: string[]) => {
  const notice = wait.hold(area, late);
  wait.update();
  return notice;
};

beforeEach(() => {
  now = 0;
  box.shown = '';
  (GameState as any).MenuManager = { InGameConfirm: box, activeModals: [] };
  wait = new ArrivalWait(() => now);
});

describe('an area the others are still loading', () => {
  it('waits as long as it takes', () => {
    expect(frame('a', ['Tala'])).toBe('Waiting for Tala.');
    now = 600;
    expect(frame('a', ['Tala'])).toBe('Waiting for Tala.');
    expect(frame('a', [])).toBe('');
  });

  it('lets the host go on alone, but only for this area', () => {
    frame('a', ['Tala']);
    expect(box.shown).toBe('');
    now = 6;
    frame('a', ['Tala']);
    expect(box.shown).toContain('Tala');
    box.press();
    expect(frame('a', ['Tala'])).toBe('');
    expect(frame('b', ['Tala'])).toBe('Waiting for Tala.');
  });

  it('takes the question away when everyone is there', () => {
    frame('a', ['Tala']);
    now = 6;
    frame('a', ['Tala']);
    frame('a', []);
    expect(box.shown).toBe('');
  });

  it('leaves other boxes alone', () => {
    frame('a', ['Tala']);
    now = 6;
    frame('a', ['Tala']);
    box.fromString('Something else');
    box.onOk = () => {};
    frame('a', []);
    expect(box.shown).toBe('Something else');
  });

  it('starts counting again after a movie', () => {
    frame('a', ['Tala']);
    now = 60;
    wait.restart();
    frame('a', ['Tala']);
    expect(box.shown).toBe('');
  });
});
