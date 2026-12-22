/**
 * @jest-environment node
 *
 * Editing the console line and posting text on the screen grid, the way the
 * game's console does.
 */
import { describe, expect, it } from '@jest/globals';
import { ConsoleLine, CONSOLE_LINE_MAX } from '@engine/console/ConsoleLine';
import { PostedStrings } from '@engine/console/PostedStrings';
import { isConsoleToggleKey, isDebugMenuKey, parseEnableCheats } from '@engine/console/GameConsole';

describe('ConsoleLine', () => {
  it('types at the caret and backspaces before it', () => {
    const line = new ConsoleLine([]);
    for(const c of 'hel') line.insert(c);
    line.left();
    line.insert('X');
    expect(line.text).toBe('heXl');
    expect(line.caret).toBe(3);
    line.backspace();
    expect(line.text).toBe('hel');
    line.left(); line.left(); line.left(); line.left();
    expect(line.caret).toBe(0);
    line.backspace();
    expect(line.text).toBe('hel');
  });

  it('holds at most 500 characters', () => {
    const line = new ConsoleLine([]);
    for(let i = 0; i < CONSOLE_LINE_MAX + 20; i++) line.insert('a');
    expect(line.text.length).toBe(CONSOLE_LINE_MAX);
  });

  it('steps through the history with Up and Down, clearing past the newest', () => {
    const history = ['heal', 'turbo', 'warp tar_m02aa'];
    const line = new ConsoleLine(history);
    line.up();
    expect(line.text).toBe('warp tar_m02aa');
    line.up(); line.up(); line.up();
    expect(line.text).toBe('heal');
    line.down();
    expect(line.text).toBe('turbo');
    line.down(); line.down();
    expect(line.text).toBe('');
  });

  it('brings back the last line with Right on an empty line', () => {
    const line = new ConsoleLine(['heal', 'turbo']);
    line.right();
    expect(line.text).toBe('turbo');
    expect(line.caret).toBe(5);
  });
});

describe('PostedStrings', () => {
  it('replaces what a new string overlaps on its row, and keeps the rest', () => {
    const posts = new PostedStrings();
    posts.post('Module: tar_m02aa', 3, 3, 10);
    posts.post('left', 0, 4, 10);
    posts.post('far right', 60, 3, 10);
    posts.post('Module: end_m01aa', 3, 3, 10);
    expect(posts.posts.map((p) => p.text)).toEqual(['left', 'far right', 'Module: end_m01aa']);
  });

  it('drops strings when their time is up', () => {
    const posts = new PostedStrings();
    posts.post('short', 0, 1, 1);
    posts.post('long', 0, 2, 5);
    posts.tick(1.5);
    expect(posts.posts.map((p) => p.text)).toEqual(['long']);
  });
});

describe('isConsoleToggleKey', () => {
  const key = (code: string, mods: Partial<KeyboardEvent> = {}) =>
    ({ code, key: '', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...mods }) as KeyboardEvent;

  it('is the key left of 1, whatever the layout prints on it', () => {
    expect(isConsoleToggleKey(key('Backquote'))).toBe(true);
    expect(isConsoleToggleKey(key('Backquote'), 2)).toBe(true);
    expect(isConsoleToggleKey(key('Backquote', { ctrlKey: true }))).toBe(false);
    expect(isConsoleToggleKey(key('KeyC', { ctrlKey: true }))).toBe(false);
  });

  it('is Ctrl+C for Polish text', () => {
    expect(isConsoleToggleKey(key('KeyC', { ctrlKey: true }), 5)).toBe(true);
    expect(isConsoleToggleKey(key('Backquote'), 5)).toBe(false);
  });

  it('leaves Shift to the debug menu', () => {
    expect(isConsoleToggleKey(key('Backquote', { shiftKey: true }))).toBe(false);
    expect(isConsoleToggleKey(key('KeyC', { ctrlKey: true, shiftKey: true }), 5)).toBe(false);
  });
});

describe('isDebugMenuKey', () => {
  const key = (code: string, mods: Partial<KeyboardEvent> = {}) =>
    ({ code, key: '', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...mods }) as KeyboardEvent;

  it('is Shift and the key left of 1, and nothing else', () => {
    expect(isDebugMenuKey(key('Backquote', { shiftKey: true }))).toBe(true);
    expect(isDebugMenuKey(key('Backquote'))).toBe(false);
    expect(isDebugMenuKey(key('Backquote', { shiftKey: true, ctrlKey: true }))).toBe(false);
    expect(isDebugMenuKey(key('KeyC', { shiftKey: true }))).toBe(false);
  });
});

describe('parseEnableCheats', () => {
  it('is on only for 1, and unset follows the build', () => {
    expect(parseEnableCheats(1, false)).toBe(true);
    expect(parseEnableCheats('1', false)).toBe(true);
    expect(parseEnableCheats(0, true)).toBe(false);
    expect(parseEnableCheats(2, true)).toBe(false);
    expect(parseEnableCheats(undefined, true)).toBe(true);
    expect(parseEnableCheats('', false)).toBe(false);
  });
});
