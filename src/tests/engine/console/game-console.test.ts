/**
 * @jest-environment node
 *
 * The console key opens the debug menu at any time; with cheats on it also
 * opens the command line, which takes every key until Enter or Escape.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { GameConsoleController, INI_ENABLE_CHEATS } from '@engine/console/GameConsole';
import { consolePosts } from '@engine/console/PostedStrings';
import { CheatConsoleManager } from '@engine/managers/CheatConsoleManager';
import { GameState } from '@engine/runtime/GameState';

function ini(enableCheats: number){
  const values: Record<string, unknown> = { [INI_ENABLE_CHEATS]: enableCheats };
  (GameState as any).iniConfig = {
    getProperty: (k: string) => values[k],
    setProperty: (k: string, v: unknown) => { values[k] = v; },
    save: async () => {},
  };
  return values;
}

const press = (key: string, code = '') =>
  ({ key, code, repeat: false, ctrlKey: false, altKey: false, metaKey: false }) as KeyboardEvent;
const typeText = (c: GameConsoleController, text: string) => { for(const ch of text) expect(c.handleKeyDown(press(ch))).toBe(true); };

afterEach(() => {
  jest.restoreAllMocks();
  consolePosts.clear();
});

describe('GameConsole', () => {
  it('opens only the debug menu while cheats are off, and leaves the game its keys', () => {
    ini(0);
    const c = new GameConsoleController();
    const seen: boolean[] = [];
    c.onChange((open) => seen.push(open));
    expect(c.handleKeyDown(press('`', 'Backquote'))).toBe(true);
    expect(c.open).toBe(true);
    expect(c.lineActive).toBe(false);
    expect(c.handleKeyDown(press('w'))).toBe(false);
    expect(c.handleKeyDown(press('Escape'))).toBe(true);
    expect(seen).toEqual([true, false]);
  });

  it('runs a typed line on Enter, shows it, and closes', () => {
    ini(1);
    const run = jest.spyOn(CheatConsoleManager, 'processCommand').mockReturnValue({ text: 'done' });
    const c = new GameConsoleController();
    c.handleKeyDown(press('`', 'Backquote'));
    expect(c.lineActive).toBe(true);
    typeText(c, 'heal');
    expect(c.line.text).toBe('heal');
    c.handleKeyDown(press('Enter'));
    expect(run).toHaveBeenCalledWith('heal');
    expect(c.open).toBe(false);
    // As in the game, the line posted at column 2 touches the "* " before it and takes its place.
    expect(consolePosts.posts.map((p) => [p.text, p.column, p.row])).toEqual([['heal', 2, 0], ['done', 0, 1]]);
  });

  it('drops the line on Escape without running it', () => {
    ini(1);
    const run = jest.spyOn(CheatConsoleManager, 'processCommand');
    const c = new GameConsoleController();
    c.handleKeyDown(press('`', 'Backquote'));
    typeText(c, 'turbo');
    c.handleKeyDown(press('Escape'));
    expect(run).not.toHaveBeenCalled();
    expect(c.open).toBe(false);
    expect(c.line.text).toBe('');
  });

  it('completes on Tab and lists the matches', () => {
    ini(1);
    const c = new GameConsoleController();
    c.handleKeyDown(press('`', 'Backquote'));
    typeText(c, 'givec');
    c.handleKeyDown(press('Tab'));
    expect(c.line.text).toBe('givec');
    expect(consolePosts.posts.filter((p) => p.row >= 6).map((p) => p.text)).toEqual(['givecomspikes', 'givecredits']);
  });

  it('keeps the setting in the INI', () => {
    const values = ini(0);
    const c = new GameConsoleController();
    c.setCheatsEnabled(true);
    expect(values[INI_ENABLE_CHEATS]).toBe(1);
    expect(c.cheatsEnabled).toBe(true);
  });
});
