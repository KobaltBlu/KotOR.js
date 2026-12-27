/**
 * The keys of the running game: held keys, screen keys, change character and
 * the solo question.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { IngameControls } from '@engine/controls/IngameControls';
import { Keyboard } from '@engine/controls/Keyboard';
import { Keymap } from '@engine/controls/KeyMapper';
import { nextScreenshotName } from '@engine/controls/screenshotName';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { EngineState } from '@engine/enums/engine/EngineState';
import { askSoloMode } from '@engine/menu/soloModeQuery';
import { FollowerCamera } from '@engine/render/FollowerCamera';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;
const press = (code: string, extra: any = {}): any => ({ code, preventDefault: jest.fn(), ...extra });

describe('keys held down', () => {
  it('count once, whatever Shift or Ctrl does, but the system keeps its own', () => {
    const keyboard = new Keyboard();
    const key = keyboard.action.KeyW;
    const down = jest.spyOn(key, 'keyDown');
    keyboard.onKeyDown(press('KeyW', { shiftKey: true, ctrlKey: true }));
    keyboard.onKeyDown(press('KeyW', { repeat: true }));
    expect(down).toHaveBeenCalledTimes(1);
    keyboard.onKeyDown(press('KeyW', { metaKey: true }));
    expect(down).toHaveBeenCalledTimes(1);
  });

  it('repeat only for actions the table marks as repeating', () => {
    const keymap = new Keymap();
    const input: any = { pressed: true, down: true };
    Object.assign(keymap, { repeatable: true, repeatwait: 500, repeatrate: 100, keyboardInput: input });
    expect(keymap.fires(0.016)).toBe(true);
    input.pressed = false;
    expect(keymap.fires(0.4)).toBe(false);
    expect(keymap.fires(0.1)).toBe(true);
    expect(keymap.fires(0.05)).toBe(false);
    expect(keymap.fires(0.05)).toBe(true);
    keymap.repeatable = false;
    expect(keymap.fires(10)).toBe(false);
  });
});

describe('screen keys', () => {
  let controls: any;
  let menu: any;
  let map: any;
  const keymap: any = { keyboardInput: { pressed: true } };

  beforeEach(() => {
    controls = Object.create(IngameControls.prototype);
    controls.getTopInputModal = (): undefined => undefined;
    menu = { open: jest.fn(), close: jest.fn(), isTabScreen: () => true };
    map = { open: jest.fn(), close: jest.fn(), isTabScreen: () => true };
    gs.MenuManager = { GetCurrentMenu: () => menu, MenuTop: { changeTab: jest.fn() } };
    gs.PartyManager = { getCurrentPlayer: () => ({ isDead: () => false }) };
  });

  it('open the screen, close it again and go over to another', () => {
    gs.Mode = EngineMode.INGAME;
    controls.pressScreenKey(keymap, menu);
    expect(menu.open).toHaveBeenCalledTimes(1);
    gs.Mode = EngineMode.GUI;
    controls.pressScreenKey(keymap, menu);
    expect(menu.close).toHaveBeenCalledTimes(1);
    controls.pressScreenKey(keymap, map);
    expect(gs.MenuManager.MenuTop.changeTab).toHaveBeenCalledWith(map);
  });

  it('do nothing while the leader is down', () => {
    gs.Mode = EngineMode.INGAME;
    gs.PartyManager = { getCurrentPlayer: () => ({ isDead: () => true }) };
    controls.pressScreenKey(keymap, menu);
    expect(menu.open).not.toHaveBeenCalled();
  });
});

describe('solo mode', () => {
  let confirm: any;
  let setSoloMode: any;

  beforeEach(() => {
    confirm = jest.fn();
    setSoloMode = jest.fn();
    gs.State = EngineState.RUNNING;
    gs.loadingModule = false;
    gs.CutsceneManager = undefined;
    gs.SOLOMODE = false;
    gs.guiAudioEmitter = { playSoundFireAndForget: jest.fn() };
    gs.AutoPauseManager = {
      SetPausedByCombat: (on: boolean) => { gs.State = on ? EngineState.PAUSED : EngineState.RUNNING; },
    };
    gs.MenuManager = { InGameConfirm: { showConfirmDialog: confirm } };
    gs.PartyManager = { party: [{}, {}], getCurrentPlayer: () => ({ isDead: () => false }), setSoloMode };
  });

  it('is asked about first, with the game waiting', () => {
    askSoloMode();
    expect(gs.State).toBe(EngineState.PAUSED);
    expect(setSoloMode).not.toHaveBeenCalled();
    confirm.mock.calls[0][1]();
    expect(setSoloMode).toHaveBeenCalledWith(true);
    expect(gs.State).toBe(EngineState.RUNNING);
  });

  it('is refused for a character on their own', () => {
    gs.PartyManager.party = [{}];
    askSoloMode();
    expect(confirm).not.toHaveBeenCalled();
    expect(gs.guiAudioEmitter.playSoundFireAndForget).toHaveBeenCalledWith('gui_error');
  });
});

describe('screenshot names', () => {
  it('take the first free number, in each game\'s own style', () => {
    expect(nextScreenshotName([], true)).toBe('KotOR0000.tga');
    expect(nextScreenshotName(['kotor0000.TGA', 'KotOR0002.tga'], true)).toBe('KotOR0001.tga');
    expect(nextScreenshotName(['K2_00000.tga'], false)).toBe('K2_00001.tga');
  });
});

describe('looking up and down at the screen edge', () => {
  it('moves at the style\'s speed and stops at its limits', () => {
    Object.assign(FollowerCamera, { tiltSpeed: 60, tiltUp: 30, tiltDown: 30, stylePitch: 0, pitch: 0 });
    FollowerCamera.tiltDir = 1;
    FollowerCamera.applyTilt(0.25);
    expect(FollowerCamera.pitch).toBeCloseTo(Math.PI / 12, 5);
    FollowerCamera.applyTilt(1);
    expect(FollowerCamera.pitch).toBeCloseTo(Math.PI / 12, 5);
    FollowerCamera.tiltDir = 1;
    FollowerCamera.applyTilt(5);
    expect(FollowerCamera.pitch).toBeCloseTo(Math.PI / 6, 5);
    FollowerCamera.tiltDir = -1;
    FollowerCamera.applyTilt(5);
    expect(FollowerCamera.pitch).toBeCloseTo(-Math.PI / 6, 5);
  });
});
