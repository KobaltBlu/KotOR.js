/**
 * @jest-environment node
 *
 * Shift and the console key open the debug menu at any time. The console key
 * alone opens the command line while cheats are on, which takes every key
 * until Enter or Escape. The two open and close on their own.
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

const press = (key: string, code = '', shiftKey = false) =>
  ({ key, code, repeat: false, ctrlKey: false, altKey: false, metaKey: false, shiftKey }) as KeyboardEvent;
const consoleKey = () => press('`', 'Backquote');
const menuKey = () => press('~', 'Backquote', true);
const typeText = (c: GameConsoleController, text: string) => { for(const ch of text) expect(c.handleKeyDown(press(ch))).toBe(true); };

afterEach(() => {
  jest.restoreAllMocks();
  consolePosts.clear();
});

describe('GameConsole', () => {
  it('leaves the console key to the game while cheats are off; Shift opens the debug menu', () => {
    ini(0);
    const c = new GameConsoleController();
    const seen: boolean[] = [];
    c.onChange((open) => seen.push(open));
    expect(c.handleKeyDown(consoleKey())).toBe(false);
    expect(c.lineActive).toBe(false);
    expect(c.open).toBe(false);
    expect(c.handleKeyDown(menuKey())).toBe(true);
    expect(c.open).toBe(true);
    expect(c.lineActive).toBe(false);
    expect(c.handleKeyDown(press('w'))).toBe(false);
    expect(c.handleKeyDown(press('Escape'))).toBe(true);
    expect(seen).toEqual([true, false]);
  });

  it('opens the command line without the debug menu', () => {
    ini(1);
    const c = new GameConsoleController();
    const seen: boolean[] = [];
    c.onChange((open) => seen.push(open));
    expect(c.handleKeyDown(consoleKey())).toBe(true);
    expect(c.lineActive).toBe(true);
    expect(c.open).toBe(false);
    expect(c.handleKeyDown(consoleKey())).toBe(true);
    expect(c.lineActive).toBe(false);
    expect(seen).toEqual([]);
  });

  it('keeps the menu and the line apart: Escape closes the line first, then the menu', () => {
    ini(1);
    const c = new GameConsoleController();
    c.handleKeyDown(menuKey());
    c.handleKeyDown(consoleKey());
    expect(c.open).toBe(true);
    expect(c.lineActive).toBe(true);
    // Shift with the console key works the menu from the line instead of typing a tilde.
    c.handleKeyDown(menuKey());
    expect(c.open).toBe(false);
    expect(c.line.text).toBe('');
    c.handleKeyDown(menuKey());
    c.handleKeyDown(press('Escape'));
    expect(c.lineActive).toBe(false);
    expect(c.open).toBe(true);
    c.handleKeyDown(press('Escape'));
    expect(c.open).toBe(false);
  });

  it('hides the stats panel while the line is open and until its reply clears', () => {
    ini(1);
    jest.spyOn(CheatConsoleManager, 'processCommand').mockReturnValue({ text: 'done' });
    const { stats, scene_gui } = GameState;
    let concealed = false;
    (GameState as any).stats = { setConcealed: (v: boolean) => { concealed = v; } };
    (GameState as any).scene_gui = undefined;
    try{
      const c = new GameConsoleController();
      c.update(0.1);
      expect(concealed).toBe(false);
      c.handleKeyDown(consoleKey());
      c.update(0.1);
      expect(concealed).toBe(true);
      typeText(c, 'heal');
      c.handleKeyDown(press('Enter'));
      c.update(0.1);
      expect(c.lineActive).toBe(false);
      expect(concealed).toBe(true);
      c.update(6);
      expect(concealed).toBe(false);
      c.handleKeyDown(consoleKey());
      c.update(0.1);
      c.handleKeyDown(press('Escape'));
      c.update(0.1);
      expect(concealed).toBe(false);
    }finally{
      Object.assign(GameState, { stats, scene_gui });
    }
  });

  it('keeps a half-typed line when the console key closes it, and drops it on Escape', () => {
    ini(1);
    const c = new GameConsoleController();
    c.handleKeyDown(consoleKey());
    typeText(c, 'hea');
    c.handleKeyDown(consoleKey());
    expect(c.lineActive).toBe(false);
    c.handleKeyDown(consoleKey());
    typeText(c, 'l');
    expect(c.line.text).toBe('heal');
    c.handleKeyDown(press('Escape'));
    c.handleKeyDown(consoleKey());
    expect(c.line.text).toBe('');
  });

  it('runs the lines of a command file, leaving out comments and empty lines', () => {
    const run = jest.spyOn(CheatConsoleManager.interpreter, 'run').mockReturnValue({ text: '' });
    CheatConsoleManager.runCommandFile('# mine\r\n\r\n  heal \r\naddlevel 2');
    expect(run.mock.calls.map(([line]) => line)).toEqual(['heal', 'addlevel 2']);
  });

  it('closes the line when cheats are turned off', () => {
    ini(1);
    const c = new GameConsoleController();
    c.handleKeyDown(consoleKey());
    typeText(c, 'heal');
    c.setCheatsEnabled(false);
    expect(c.lineActive).toBe(false);
    expect(c.line.text).toBe('');
    c.setCheatsEnabled(true);
    expect(c.lineActive).toBe(false);
  });

  it('runs a typed line on Enter, shows it, and closes', () => {
    ini(1);
    const run = jest.spyOn(CheatConsoleManager, 'processCommand').mockReturnValue({ text: 'done' });
    const c = new GameConsoleController();
    c.handleKeyDown(consoleKey());
    expect(c.lineActive).toBe(true);
    typeText(c, 'heal');
    expect(c.line.text).toBe('heal');
    c.handleKeyDown(press('Enter'));
    expect(run).toHaveBeenCalledWith('heal');
    expect(c.lineActive).toBe(false);
    // As in the game, the line posted at column 2 touches the "* " before it and takes its place.
    expect(consolePosts.posts.map((p) => [p.text, p.column, p.row])).toEqual([['heal', 2, 0], ['done', 0, 1]]);
  });

  it('drops the line on Escape without running it', () => {
    ini(1);
    const run = jest.spyOn(CheatConsoleManager, 'processCommand');
    const c = new GameConsoleController();
    c.handleKeyDown(consoleKey());
    typeText(c, 'turbo');
    c.handleKeyDown(press('Escape'));
    expect(run).not.toHaveBeenCalled();
    expect(c.lineActive).toBe(false);
    expect(c.line.text).toBe('');
  });

  it('completes on Tab and lists the matches', () => {
    ini(1);
    const c = new GameConsoleController();
    c.handleKeyDown(consoleKey());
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
