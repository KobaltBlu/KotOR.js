/**
 * Small input rules: reversed mouse buttons, popups, key numbers, held keys and pads.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { TLKManager } from '@core/managers/TLKManager';
import { ApplicationProfile } from '@core/utility/ApplicationProfile';
import { AnalogInput } from '@engine/controls/AnalogInput';
import { GamePad } from '@engine/controls/GamePad';
import { quickMenuLabel } from '@engine/controls/GamepadQuickMenu';
import { IngameControls } from '@engine/controls/IngameControls';
import { Keyboard } from '@engine/controls/Keyboard';
import { KeyCodeToLanguage0, language0ToKeyCode } from '@engine/controls/KeyMapper';
import { keyDisplayName } from '@engine/controls/keyNames';
import { setLocalWords } from '@engine/controls/localWords';
import { Mouse } from '@engine/controls/Mouse';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;

beforeEach(() => {
  jest.restoreAllMocks();
  setLocalWords('gamepad', undefined);
  setLocalWords('custom', undefined);
});

describe('reversed mouse buttons', () => {
  it.each([[false, true, false], [true, false, true]])('reverse %s: the left button is held as left %s, right %s', (reverse, left, right) => {
    jest.spyOn(Mouse, 'isReverseButtonsEnabled').mockReturnValue(reverse);
    Mouse.updateButtonStateFromEvent({ type: 'mousedown', button: 0, buttons: 1 } as any);
    expect([Mouse.leftDown, Mouse.rightDown]).toEqual([left, right]);
    Mouse.updateButtonStateFromEvent({ type: 'mouseup', button: 0, buttons: 0 } as any);
    expect([Mouse.leftDown, Mouse.rightDown]).toEqual([false, false]);
  });
});

describe('controls the mouse can reach', () => {
  const menu = (name: string, takesInput = true): any => ({ acceptsPadInput: takesInput, isVisible: () => true, getActiveControls: () => [name] });
  it('are only those of the top popup', () => {
    const controls: any = Object.create(IngameControls.prototype);
    G.MenuManager = { activeMenus: [menu('screen')], activeModals: [menu('container'), menu('message box'), menu('bark', false)] };
    expect(controls.MenuGetActiveUIElements()).toEqual(['message box']);
    G.MenuManager.activeModals = [];
    expect(controls.MenuGetActiveUIElements()).toEqual(['screen']);
  });
});

describe('key numbers', () => {
  const KEYS: Record<number, string> = {
    26: 'AltLeft', 27: 'AltRight', 38: 'PrintScreen', 91: 'F13', 92: 'F14', 93: 'F15', 94: 'Minus', 95: 'Equal', 96: 'Backspace',
    97: 'BracketLeft', 98: 'BracketRight', 99: 'Semicolon', 100: 'Quote', 101: 'Backquote', 102: 'Backslash', 103: 'Comma',
    104: 'Period', 105: 'Slash', 106: 'NumpadMultiply', 107: 'NumpadComma', 108: 'NumpadDivide',
  };
  it('name the same key both ways, and the keyboard has each', () => {
    const keyboard = new Keyboard();
    for(const [number, code] of Object.entries(KEYS)){
      expect(language0ToKeyCode(Number(number))).toBe(code);
      expect((KeyCodeToLanguage0 as any)[code]).toBe(Number(number));
      expect((keyboard.action as any)[code]).toBeDefined();
    }
  });
});

describe('keyboard', () => {
  it('counts Print Screen as pressed when only its release arrives', () => {
    const keyboard = new Keyboard();
    keyboard.onKeyUp({ code: 'PrintScreen' } as any);
    expect([keyboard.action.PrintScreen.pressed, keyboard.action.PrintScreen.down]).toEqual([true, false]);
  });

  it('forgets held and unread keys when released', () => {
    const keyboard = new Keyboard();
    keyboard.action.KeyW.keyDown();
    keyboard.releaseAll();
    expect([keyboard.action.KeyW.pressed, keyboard.action.KeyW.down]).toEqual([false, false]);
  });
});

describe('a stick held in a menu', () => {
  const steps = (stick: AnalogInput, frames: number) => {
    const at: number[] = [];
    for(let i = 0; i < frames; i++){
      stick.updateWithValue(1, 0.01);
      if(stick.pressed) at.push(i);
    }
    return at;
  };
  it('steps once, then 25 times a second after half a second', () => {
    expect(steps(new GamePad().stick_l_y, 62)).toEqual([0, 49, 53, 57, 61]);
  });
  it('scrolls sooner on the right stick', () => {
    expect(steps(new GamePad().stick_r_y, 30).slice(0, 2)).toEqual([0, 24]);
  });
});

describe('the cursor with a pad plugged in', () => {
  it.each([[GameEngineType.TSL, true], [GameEngineType.KOTOR, false]])('game %s hides it for a still mouse: %s', (game, hidden) => {
    G.GameKey = game;
    const controls: any = Object.create(IngameControls.prototype);
    Object.assign(controls, { gamePad: { gamePad: {} }, controllerHidesCursor: false, pointerIdle: 0.3 });
    expect(controls.isCursorHidden()).toBe(false);
    controls.pointerIdle = 0.5;
    expect(controls.isCursorHidden()).toBe(hidden);
    controls.gamePad = {};
    expect(controls.isCursorHidden()).toBe(false);
  });
});

describe('TSL\'s own words', () => {
  const LANGUAGES = ['en', 'fr', 'it', 'de', 'es'];
  const list = (lines: number) => LANGUAGES.flatMap((l) => Array.from({ length: lines }, (_, i) => `${l}${i}`)).join('\r\n');
  const state = { stealth: true, switchWeapons: true, soloMode: false };

  it.each([[0, 'en'], [1, 'fr'], [2, 'de'], [3, 'it'], [4, 'es']])('language %s reads the %s lines', (id, prefix) => {
    ApplicationProfile.GameKey = GameEngineType.TSL;
    TLKManager.TLKObject = { LanguageID: id } as any;
    setLocalWords('gamepad', list(8));
    setLocalWords('custom', list(11));
    expect(quickMenuLabel('quicksave', state)).toBe(`${prefix}4`);
    expect(keyDisplayName(87)).toBe(`${prefix}7`);
  });

  it('are English without the lists', () => {
    ApplicationProfile.GameKey = GameEngineType.TSL;
    expect([quickMenuLabel('quicksave', state), keyDisplayName(87)]).toEqual(['Quick Save', 'Spacebar']);
  });
});
