/**
 * A menu button is clicked only when the mouse is let go over it.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GUIControlTypeMask } from '@core/enums/gui/GUIControlTypeMask';
import { IngameControls } from '@engine/controls/IngameControls';
import { Mouse } from '@engine/controls/Mouse';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { GameState } from '@engine/runtime/GameState';

const control = (name: string, parent?: any): any => {
  const click = jest.fn();
  return {
    name, parent, click, menu: {}, objectType: GUIControlTypeMask.GUIControl,
    widget: { visible: true, parent: {} }, eventListeners: { click: [click] },
    processEventListener: (event: string) => { if(event === 'click') click(); return false; },
  };
};

let controls: any;
let under: any[];
let hitWorld: jest.Mock;

beforeEach(() => {
  under = [];
  hitWorld = jest.fn();
  controls = Object.create(IngameControls.prototype);
  controls.MenuGetActiveUIElements = () => under;
  jest.spyOn(Mouse, 'Update').mockImplementation(() => {});
  const overlay = {};
  Object.assign(GameState as any, {
    noClickTimer: 0, Mode: EngineMode.INGAME, GameOverManager: undefined,
    MenuManager: { GetCurrentMenu: () => overlay, InGameOverlay: overlay },
    CursorManager: { onMouseHitInteractive: hitWorld },
    guiAudioEmitter: { playSoundFireAndForget: jest.fn() },
  });
});

const press = (x: number, over: any[]) => { under = over; controls.primaryDownAt(x, 10, false); };
const release = (x: number, over: any[]) => { under = over; controls.primaryUpAt(x, 10); };

describe('letting go of a menu button', () => {
  it('clicks when the pointer is still on it', () => {
    const button = control('BTN_NEWGAME');
    press(10, [button]);
    release(14, [button]);
    expect(button.click).toHaveBeenCalledTimes(1);
  });

  it('plays the control\'s click sound, or none for one that makes its own', () => {
    const played = GameState.guiAudioEmitter.playSoundFireAndForget as jest.Mock;
    for(const clickSound of ['gui_click', '']){
      const button = Object.assign(control('LBL_ACTION0'), { clickSound });
      press(10, [button]);
      release(10, [button]);
      expect(button.click).toHaveBeenCalledTimes(1);
    }
    expect(played.mock.calls).toEqual([['gui_click']]);
  });

  it('does nothing when the pointer slid off, to another button, the screen or the world', () => {
    const button = control('BTN_NEWGAME');
    const other = control('BTN_LOADGAME');
    press(10, [button]);
    release(200, [other]);
    press(10, [button]);
    release(300, []);
    expect(button.click).not.toHaveBeenCalled();
    expect(other.click).not.toHaveBeenCalled();
    expect(hitWorld).not.toHaveBeenCalled();
    expect(Mouse.clickItem).toBeUndefined();
  });

  it('counts a control inside the pressed one', () => {
    const row = control('row');
    press(10, [row]);
    release(20, [control('icon', row)]);
    expect(row.click).toHaveBeenCalledTimes(1);
  });

  it('keeps the click when the button slid away under a still pointer', () => {
    const button = control('LBL_TARGET');
    press(10, [button]);
    release(10, []);
    expect(button.click).toHaveBeenCalledTimes(1);
  });
});

describe('while the party is on its way out of the area', () => {
  afterEach(() => { GameState.areaTransitionPending = false; });

  it('buttons and the world take no clicks', () => {
    const button = control('BTN_CHAR');
    press(10, [button]);
    GameState.areaTransitionPending = true;
    release(10, [button]);
    press(10, [button]);
    release(10, [button]);
    press(10, []);
    release(10, []);
    expect(button.click).not.toHaveBeenCalled();
    expect(hitWorld).not.toHaveBeenCalled();
  });

  it('the character being walked stops and held keys are let go', () => {
    const playerControl = { axisForward: 1, axisRight: 0.5, walking: false, active: true };
    (GameState as any).PartyManager = { party: [{ playerControl }] };
    controls.keyboard = { releaseAll: jest.fn(), onFrameEnd: jest.fn() };
    controls.holdInput(0.1);
    expect(playerControl).toMatchObject({ axisForward: 0, axisRight: 0, active: false });
    expect(controls.keyboard.releaseAll).toHaveBeenCalled();
  });
});

describe('clicking during a conversation', () => {
  let playerSkip: jest.Mock;

  beforeEach(() => {
    playerSkip = jest.fn();
    Object.assign(GameState as any, { Mode: EngineMode.DIALOG, CutsceneManager: { playerSkip } });
  });

  it('skips when the button goes down, and not again when it comes up', () => {
    press(10, []);
    expect(playerSkip).toHaveBeenCalledTimes(1);
    release(10, []);
    expect(playerSkip).toHaveBeenCalledTimes(1);
  });

  it('skips once for every press, however fast', () => {
    for(let i = 0; i < 5; i++){ press(10, []); release(10, []); }
    expect(playerSkip).toHaveBeenCalledTimes(5);
  });

  it('letting go frees the replies for the next click, but not for the click that brought them up', () => {
    const cutscene = (GameState as any).CutsceneManager;
    playerSkip.mockImplementation(() => { cutscene.replySelectLocked = true; });
    const lockedAtClick: boolean[] = [];
    const reply = control('reply');
    reply.click.mockImplementation(() => { lockedAtClick.push(cutscene.replySelectLocked); });
    press(10, [reply]);
    release(10, [reply]);
    playerSkip.mockImplementation(() => undefined);
    press(10, [reply]);
    release(10, [reply]);
    expect(lockedAtClick).toEqual([true, false]);
  });

  it('leaves the line alone for a popup on top, a right press, or outside a conversation', () => {
    const popup = { isVisible: () => true, getActiveControls: (): any[] => [] };
    (GameState as any).MenuManager.activeModals = [popup];
    press(10, []);
    (GameState as any).MenuManager.activeModals = [];
    controls.primaryDownAt(10, 10, false, false);
    GameState.Mode = EngineMode.INGAME;
    press(10, []);
    expect(playerSkip).not.toHaveBeenCalled();
  });
});
