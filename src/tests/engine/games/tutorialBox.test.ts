/**
 * The tutorial box turns its pages, holds the world still, and carries out what
 * it interrupted once its last page is closed.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { AutoPauseState } from '@engine/enums/engine/AutoPauseState';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { EngineState } from '@engine/enums/engine/EngineState';
import { InGameConfirm } from '@engine/games/kotor/menu/InGameConfirm';
import { GameMenu } from '@engine/gui';
import { TutorialManager } from '@engine/managers/TutorialManager';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
let box: any;
let performed: jest.Mock;

beforeEach(() => {
  jest.restoreAllMocks();
  jest.spyOn(GameMenu.prototype, 'open').mockImplementation(function(this: any){ this.bVisible = true; });
  jest.spyOn(GameMenu.prototype, 'close').mockImplementation(function(this: any){ this.bVisible = false; });
  const button = () => ({ text: '', setText(text: string){ this.text = text; }, getText(){ return this.text; }, show(){}, hide(){} });
  box = Object.create(InGameConfirm.prototype);
  Object.assign(box, {
    tutorialRow: -1, tutorialPage: 0,
    BTN_OK: button(), BTN_CANCEL: button(),
    LB_MESSAGE: { extent: {}, children: [{ textSize: { y: 40 } }], text: '', setItem(text: string){ this.text = text; }, resizeControl(){}, updateList(){} },
    resizeModal(){}, recalculatePosition(){},
  });
  box.BTN_CANCEL.text = 'Cancel';
  G.GameKey = GameEngineType.KOTOR;
  G.Mode = EngineMode.INGAME;
  G.State = EngineState.RUNNING;
  G.AutoPauseManager = { SetPausedByCombat: jest.fn((paused: boolean, reason?: number) => { G.State = paused ? EngineState.PAUSED : EngineState.RUNNING; G.AutoPauseManager.CurrentReason = reason; }) };
  G.TutorialManager = TutorialManager;
  G.TutorialWindowTracker = [];
  G.iniConfig = { getProperty: () => 1 };
  G.TLKManager = { GetStringById: (id: number) => ({ Value: `tlk ${id}` }) };
  G.MenuManager = { InGameConfirm: box };
  const rows: any = [];
  rows[0] = { message0: '100', message1: '101', message2: '****' };
  rows[34] = { message0: '340', message1: '****', message2: '****' };
  rows[35] = { message0: '350', message1: '****', message2: '****' };
  G.TwoDAManager = { datatables: new Map([['tutorial', { rows }]]) };
  jest.spyOn(TutorialManager, 'isPopupAllowed').mockReturnValue(true);
  jest.spyOn(TutorialManager, 'hasSeen').mockImplementation((id: number) => !!G.TutorialWindowTracker[id]);
  TutorialManager.reset();
  performed = jest.fn();
});

describe('tutorial box', () => {
  it('shows both pages, then performs the action', () => {
    expect(TutorialManager.showWindow(0, performed as any)).toBe(true);
    expect([box.LB_MESSAGE.text, box.BTN_OK.text]).toEqual(['tlk 100', 'tlk 38623']);
    expect(G.State).toBe(EngineState.PAUSED);

    box.pressOk();
    expect([box.LB_MESSAGE.text, box.BTN_OK.text]).toEqual(['tlk 101', 'tlk 1580']);
    expect([box.bVisible, performed.mock.calls.length]).toEqual([true, 0]);

    box.pressOk();
    expect([box.bVisible, performed.mock.calls.length]).toEqual([false, 1]);
    expect(G.State).toBe(EngineState.RUNNING);
  });

  it('leaves a game the player had paused as it was', () => {
    G.State = EngineState.PAUSED;
    TutorialManager.showWindow(34, performed as any);
    box.pressOk();
    expect(G.State).toBe(EngineState.PAUSED);
  });

  it('does not stop a game shared with others', () => {
    setMultiplayerRole('guest');
    TutorialManager.showWindow(34, performed as any);
    expect(G.State).toBe(EngineState.RUNNING);
    box.pressOk();
    box.showScriptMessage(7);
    G.State = EngineState.PAUSED;
    box.pressOk();
    setMultiplayerRole('single');
    expect(G.State).toBe(EngineState.PAUSED);
  });

  it('shows once', () => {
    TutorialManager.showWindow(34, performed as any);
    G.TutorialWindowTracker[34] = true;
    box.pressOk();
    expect(TutorialManager.showWindow(34, performed as any)).toBe(false);
  });
});

describe("a script's message box", () => {
  it('holds the world until it is closed, and ends any pause then', () => {
    box.showScriptMessage(7);
    expect([box.LB_MESSAGE.text, G.State]).toEqual(['tlk 7', EngineState.PAUSED]);
    box.pressOk();
    expect(G.State).toBe(EngineState.RUNNING);

    G.AutoPauseManager.SetPausedByCombat(true, AutoPauseState.Manual);
    box.showScriptMessage(7);
    box.pressOk();
    expect(G.State).toBe(EngineState.RUNNING);

    G.AutoPauseManager.SetPausedByCombat(true, AutoPauseState.EnemySighted);
    box.showScriptMessage(7);
    box.pressOk();
    expect(G.State).toBe(EngineState.RUNNING);

    // The next box in the same window leaves the player's pause alone
    G.AutoPauseManager.SetPausedByCombat(true, AutoPauseState.Manual);
    box.fromStringRef(7);
    box.pressOk();
    expect(G.State).toBe(EngineState.PAUSED);
  });

  it('does not pause a conversation, and other boxes do not pause at all', () => {
    box.fromStringRef(7);
    expect(G.State).toBe(EngineState.RUNNING);
    G.Mode = EngineMode.DIALOG;
    box.showScriptMessage(7);
    expect(G.State).toBe(EngineState.RUNNING);
  });
});

describe('Pazaak help box', () => {
  it('turns pages forward and back and reports the last one', () => {
    const closed = jest.fn();
    box.showHelp([1, 2], closed);
    expect([box.LB_MESSAGE.text, box.BTN_OK.text, box.showCancel]).toEqual(['tlk 1', 'tlk 38623', false]);
    box.pressOk();
    expect([box.LB_MESSAGE.text, box.BTN_CANCEL.text, box.showCancel]).toEqual(['tlk 2', 'tlk 38624', true]);
    box.pressCancel();
    expect([box.LB_MESSAGE.text, box.showCancel]).toEqual(['tlk 1', false]);
    box.pressOk();
    expect(closed).not.toHaveBeenCalled();
    box.pressOk();
    expect(closed.mock.calls).toEqual([[true]]);
    expect([box.bVisible, box.BTN_OK.text, box.BTN_CANCEL.text]).toEqual([false, 'tlk 1580', 'Cancel']);
  });

  it('opens the next box from the one that closed', () => {
    box.showHelp([1], () => box.showHelp([2], () => {}));
    box.pressOk();
    expect([box.bVisible, box.LB_MESSAGE.text]).toEqual([true, 'tlk 2']);
  });

  it('asks a question with its own buttons', () => {
    const closed = jest.fn();
    box.showHelp([1], closed, 32333, 38626);
    expect([box.BTN_OK.text, box.BTN_CANCEL.text, box.showCancel]).toEqual(['tlk 32333', 'tlk 38626', true]);
    box.pressCancel();
    expect(closed.mock.calls).toEqual([[false]]);
  });
});

describe('attack tutorials', () => {
  it('carries out the first attack, and drops one ordered within 3 seconds of another', () => {
    let now = 1000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    expect(TutorialManager.interruptAttack(performed as any)).toBe(true);
    G.TutorialWindowTracker[34] = true;
    box.pressOk();
    expect(performed).toHaveBeenCalledTimes(1);

    expect(TutorialManager.interruptAttack(performed as any)).toBe(false);
    now += 4000;
    expect(TutorialManager.interruptAttack(performed as any)).toBe(false);
    now += 1000;
    expect(TutorialManager.interruptAttack(performed as any)).toBe(true);
    expect(box.LB_MESSAGE.text).toBe('tlk 350');
    box.pressOk();
    expect(performed).toHaveBeenCalledTimes(1);
  });
});
