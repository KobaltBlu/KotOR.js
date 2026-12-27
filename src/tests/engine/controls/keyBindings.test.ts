/**
 * Arrow keys as game keys, keys taken from an action in Key Mapping, and the key that skips a movie.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it } from '@jest/globals';
import '@engine/module';
import { KeyMapAction } from '@core/enums/controls/KeyMapAction';
import { TwoDAManager } from '@core/managers/TwoDAManager';
import { Keyboard } from '@engine/controls/Keyboard';
import { KeyMapper } from '@engine/controls/KeyMapper';
import { resolveMinigameKeyAxisX, resolveMinigameKeyAxisZ, resolveSwoopSteering } from '@engine/controls/IngameControls';
import { MenuKeyboardMapping } from '@engine/games/kotor/menu/MenuKeyboardMapping';
import { GameState } from '@engine/runtime/GameState';

const row = (label: string, name: string, language0: number, cols: Record<string, string>) =>
  ({ __rowlabel: label, name, language0: String(language0), disabled: '0', ...cols });
const mini = { icminigame: '1' };
const play = { icpc: '1', remappable: '1' };

// Rows as keymap.2da has them in both games.
const rows = [
  row('action210', 'Inventory', 59, play), row('action209', 'Equip', 71, play),
  row('action282a', 'MGActionUp', 73, { ...mini, remappable: '1' }), row('action282b', 'MGActionDown', 69, { ...mini, remappable: '1' }),
  row('action283a', 'MGActionLeft', 51, { ...mini, remappable: '1' }), row('action283b', 'MGActionRight', 54, { ...mini, remappable: '1' }),
  row('action285a', 'ArrowUp', 9, mini), row('action285b', 'ArrowDown', 10, mini),
  row('action286a', 'ArrowLeft', 7, mini), row('action286b', 'ArrowRight', 8, mini),
];

let keyboard: Keyboard;
let ini: { Keymapping: Record<string, number> };
const actions = KeyMapper.Actions as any;
const key = (code: string): any => ({ code, preventDefault(){} });
const hold = (...codes: string[]) => codes.forEach((code) => keyboard.onKeyDown(key(code)));

beforeEach(() => {
  TwoDAManager.datatables.set('keymap', { rows } as any);
  TwoDAManager.datatables.delete('bindablekeys');
  for(const name of Object.keys(actions)) actions[name] = undefined;
  KeyMapper.ACTIONS_ALL = [];
  KeyMapper.Init();
  keyboard = new Keyboard();
  ini = { Keymapping: {} };
  (GameState as any).iniConfig = {
    getProperty: (path: string) => path === 'Keymapping' ? ini.Keymapping : undefined,
    setProperty: (path: string, value: number) => { ini.Keymapping[path.split('.')[1]] = value; },
    deleteProperty: (path: string) => { delete ini.Keymapping[path.split('.')[1]]; },
    save: async () => {},
  };
  (GameState as any).controls = { keyboard };
  KeyMapper.BindKeyboard(keyboard, GameState.iniConfig);
});

describe('arrow keys', () => {
  it('steer a minigame both ways', () => {
    hold('ArrowRight', 'ArrowUp');
    expect([resolveMinigameKeyAxisX(), resolveMinigameKeyAxisZ()]).toEqual([1, 1]);
    keyboard.releaseAll();
    hold('ArrowLeft', 'ArrowDown');
    expect([resolveMinigameKeyAxisX(), resolveMinigameKeyAxisZ()]).toEqual([-1, -1]);
  });

  it('add to the player\'s own keys, to at most 1', () => {
    hold('ArrowRight', 'KeyD');
    expect(resolveMinigameKeyAxisX()).toBe(1);
    hold('KeyA');
    expect(resolveMinigameKeyAxisX()).toBe(1);
    keyboard.onKeyUp(key('KeyD'));
    expect(resolveMinigameKeyAxisX()).toBe(0);
  });

  it('give way to the mouse and stick on a TSL swoop, and add to the stick on a K1 one', () => {
    expect(resolveSwoopSteering(true, 10, 0.25, -1)).toBe(0.75);
    expect(resolveSwoopSteering(true, -90, 0, 1)).toBe(-1);
    expect(resolveSwoopSteering(true, 0, 0, 1)).toBe(1);
    expect(resolveSwoopSteering(false, 10, 0.25, -1)).toBe(-0.75);
  });

  it('work for an action set to one in the ini', () => {
    ini.Keymapping.action210 = 9;
    KeyMapper.BindKeyboard(keyboard, GameState.iniConfig);
    hold('ArrowUp');
    expect(actions.action210.keyboardInput.pressed).toBe(true);
  });

  it('can be chosen in Key Mapping only where the key table allows it', () => {
    const menu: any = Object.create(MenuKeyboardMapping.prototype);
    menu.LST_EventList = { children: [], clearSelection(){} };
    const pick = (bindable: string) => {
      TwoDAManager.datatables.set('bindablekeys', { getByID: (id: string) => id === 'KEY3' ? { bindable } : undefined } as any);
      actions.action210.beginEditSession();
      menu.capturing = true;
      menu.captureItem = { node: actions.action210, setCapturing(){} };
      menu.onCaptureKeyUp({ code: 'ArrowUp', key: 'ArrowUp' });
      return actions.action210.editLanguage0;
    };
    expect(pick('1')).toBe(9);
    expect(pick('0')).toBe(59);
  });
});

describe('a key given to another action', () => {
  const give = (to: any, language0: number) => {
    const menu: any = Object.create(MenuKeyboardMapping.prototype);
    menu.LST_EventList = { children: [], clearSelection(){} };
    menu.close = () => {};
    for(const action of KeyMapper.ACTIONS_ALL) action.beginEditSession();
    menu.assignKey({ node: to }, language0, 'x');
    menu.acceptAndClose();
  };

  it('stops working for the first one at once', () => {
    give(actions.action209, 59);
    hold('KeyI');
    expect(actions.action209.keyboardInput.pressed).toBe(true);
    expect(actions.action210.keyboardInput).toBeUndefined();
  });

  it('leaves a minigame action without a key too, also after a restart', () => {
    give(actions[KeyMapAction.MGActionRight], 51);
    expect(actions[KeyMapAction.MGActionLeft].keyboardInput).toBeUndefined();
    KeyMapper.BindKeyboard(keyboard, GameState.iniConfig);
    expect(actions[KeyMapAction.MGActionLeft].keyboardInput).toBeUndefined();
    hold('KeyA');
    expect(resolveMinigameKeyAxisX()).toBe(1);
  });
});

describe('saved keys', () => {
  it('go by the games\' own names, and replace a lower-case one from an earlier save', () => {
    ini.Keymapping = { Action283A: 54, action283a: 52 };
    KeyMapper.BindKeyboard(keyboard, GameState.iniConfig);
    expect(actions[KeyMapAction.MGActionLeft].language0).toBe(52);
    const map = actions[KeyMapAction.MGActionLeft];
    map.editLanguage0 = 60;
    map.editDirty = true;
    const menu = Object.create(MenuKeyboardMapping.prototype) as any;
    menu.close = () => {};
    menu.clearCapture = () => {};
    menu.acceptAndClose();
    expect(ini.Keymapping).toEqual({ Action283A: 60 });
  });
});

describe('skipping a movie', () => {
  it('is Escape, not Space', () => {
    hold('Space');
    expect(actions[KeyMapAction.MovieSkip].keyboardInput.pressed).toBe(false);
    hold('Escape');
    expect(actions[KeyMapAction.MovieSkip].keyboardInput.pressed).toBe(true);
  });
});
