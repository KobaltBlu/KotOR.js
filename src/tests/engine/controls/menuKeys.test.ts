/**
 * Enter and the arrow keys work menus like the pad's A button and d-pad.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { IngameControls } from '@engine/controls/IngameControls';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { GameState } from '@engine/runtime/GameState';

const makeMenu = (): any => {
  const menu: any = {
    acceptsPadInput: true,
    isVisible: () => true,
    padTarget: () => menu,
    ownsMenuKey: jest.fn(() => false),
    triggerControllerAPress: jest.fn(),
    triggerControllerDUpPress: jest.fn(),
    triggerControllerDDownPress: jest.fn(),
    triggerControllerDLeftPress: jest.fn(),
    triggerControllerDRightPress: jest.fn(),
  };
  return menu;
};
const key = (code: string, extra: any = {}): any => ({ code, key: code === 'NumpadEnter' ? 'Enter' : code, ...extra });

let controls: any;
let menu: any;
let playing: boolean;

beforeEach(() => {
  playing = false;
  menu = makeMenu();
  controls = Object.create(IngameControls.prototype);
  controls.keyboard = { action: { Enter: { pressed: true }, NumpadEnter: { pressed: true } } };
  (GameState as any).VideoManager = { isMoviePlaying: () => playing };
  (GameState as any).MenuManager = { activeModals: [], GetCurrentMenu: () => menu };
  (GameState as any).Mode = EngineMode.GUI;
});

describe('menu keys', () => {
  it.each(['Enter', 'NumpadEnter'])('%s presses, once per press, and is used up', (code) => {
    expect(controls.pressMenuKey(key(code))).toBe(true);
    expect(controls.keyboard.action[code].pressed).toBe(false);
    controls.pressMenuKey(key(code, { repeat: true }));
    expect(menu.triggerControllerAPress).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['ArrowUp', 'triggerControllerDUpPress'],
    ['ArrowDown', 'triggerControllerDDownPress'],
    ['ArrowLeft', 'triggerControllerDLeftPress'],
    ['ArrowRight', 'triggerControllerDRightPress'],
  ])('%s moves', (code, method) => {
    expect(controls.pressMenuKey(key(code))).toBe(true);
    expect(menu[method]).toHaveBeenCalledTimes(1);
  });

  it('goes to the top popup, in play and in conversations too', () => {
    const box = makeMenu();
    (GameState as any).MenuManager.activeModals = [box];
    for(const mode of [EngineMode.GUI, EngineMode.INGAME, EngineMode.DIALOG]){
      (GameState as any).Mode = mode;
      controls.pressMenuKey(key('Enter'));
    }
    expect(box.triggerControllerAPress).toHaveBeenCalledTimes(3);
    expect(menu.triggerControllerAPress).not.toHaveBeenCalled();
  });

  it('leaves Enter to the conversation, and all keys to play and movies', () => {
    (GameState as any).Mode = EngineMode.DIALOG;
    expect(controls.pressMenuKey(key('Enter'))).toBe(false);
    expect(controls.keyboard.action.Enter.pressed).toBe(true);
    (GameState as any).Mode = EngineMode.INGAME;
    expect(controls.pressMenuKey(key('ArrowLeft'))).toBe(false);
    (GameState as any).Mode = EngineMode.GUI;
    playing = true;
    expect(controls.pressMenuKey(key('Enter'))).toBe(false);
    expect(menu.triggerControllerAPress).not.toHaveBeenCalled();
  });

  it('leaves a key that the menu or an open list answers itself', () => {
    expect(controls.pressMenuKey(key('Enter'), true)).toBe(false);
    menu.ownsMenuKey.mockReturnValue(true);
    expect(controls.pressMenuKey(key('Enter'))).toBe(false);
    expect(controls.pressMenuKey(key('ArrowDown'))).toBe(false);
    expect(menu.triggerControllerAPress).not.toHaveBeenCalled();
    expect(menu.triggerControllerDDownPress).not.toHaveBeenCalled();
  });
});
