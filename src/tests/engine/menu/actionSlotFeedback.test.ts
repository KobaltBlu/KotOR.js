/**
 * What an action slot does when it is used or stepped: sounds, the blink and the feedback line.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { AutoPauseState } from '@engine/enums/engine/AutoPauseState';
import { ActionMenuManager } from '@engine/menu/ActionMenuManager';
import { IngameControls } from '@engine/controls/IngameControls';

const gs = GameState as any;
let sounds: string[];
let signalled: number[];
let used: jest.SpiedFunction<typeof ActionMenuManager.activateMenuItem>;
const target = () => ActionMenuManager.ActionPanels.targetPanels[0];
const self = () => ActionMenuManager.ActionPanels.selfPanels[1];
const entry = (id: number, over: any = {}) => ({ id, icon: 'icon' + id, name: 'n' + id, ...over }) as any;

beforeEach(() => {
  sounds = [];
  signalled = [];
  gs.guiAudioEmitter = { playSoundFireAndForget: (name: string) => sounds.push(name) };
  gs.AutoPauseManager = { SignalAutoPauseEvent: (state: number) => signalled.push(state) };
  gs.ActionMenuManager = ActionMenuManager;
  ActionMenuManager.InitActionMenuPanels();
  ActionMenuManager.slotBlinks.clear();
  ActionMenuManager.clearFeedback();
  ActionMenuManager.oPC = { clientCombatMode: false } as any;
  ActionMenuManager.oTarget = {} as any;
  used = jest.spyOn(ActionMenuManager, 'activateMenuItem').mockImplementation((() => {}) as any);
  used.mockClear();
});

describe('using a slot', () => {
  it('plays the use sound and blinks the icon out and back', () => {
    target().addAction(entry(1));
    ActionMenuManager.onTargetMenuAction(0);
    expect(sounds).toEqual(['gui_actuse']);
    expect(used).toHaveBeenCalledTimes(1);
    const opacity = () => ActionMenuManager.getSlotBlinkOpacity(true, 0, 'icon1');
    expect(opacity()).toBe(1);
    ActionMenuManager.updateSlotBlinks(0.05);
    expect(opacity()).toBeCloseTo(0.5);
    ActionMenuManager.updateSlotBlinks(0.05);
    expect(opacity()).toBeCloseTo(0);
    ActionMenuManager.updateSlotBlinks(0.05);
    expect(opacity()).toBeCloseTo(0.5);
    ActionMenuManager.updateSlotBlinks(0.06);
    expect(opacity()).toBeUndefined();
  });

  it('stops blinking when the slot shows something else', () => {
    self().addAction(entry(1));
    ActionMenuManager.onSelfMenuAction(1);
    expect(ActionMenuManager.getSlotBlinkOpacity(false, 1, 'icon2')).toBeUndefined();
    expect(ActionMenuManager.getSlotBlinkOpacity(false, 1, 'icon1')).toBeUndefined();
  });

  it('only plays the error sound for a greyed entry', () => {
    target().addAction(entry(1, { enabled: false }));
    self().addAction(entry(2, { enabled: false }));
    ActionMenuManager.onTargetMenuAction(0);
    ActionMenuManager.onSelfMenuAction(1);
    expect(sounds).toEqual(['gui_error', 'gui_error']);
    expect(used).not.toHaveBeenCalled();
    expect(ActionMenuManager.slotBlinks.size).toBe(0);
  });

  it('is silent for a personal action in combat, and for an empty slot', () => {
    ActionMenuManager.onSelfMenuAction(1);
    ActionMenuManager.onTargetMenuAction(0);
    self().addAction(entry(1));
    ActionMenuManager.oPC = { clientCombatMode: true } as any;
    ActionMenuManager.onSelfMenuAction(1);
    expect(sounds).toEqual([]);
    expect(used).toHaveBeenCalledTimes(1);
  });
});

describe('stepping a slot', () => {
  it('scrolls with a sound, and counts as using the menu even with one entry', () => {
    target().addAction(entry(1));
    expect(ActionMenuManager.stepSlot(true, 0, 1)).toBe(false);
    expect(sounds).toEqual([]);
    expect(signalled).toEqual([AutoPauseState.ActionMenuUsed]);
    target().addAction(entry(2));
    expect(ActionMenuManager.stepSlot(true, 0, 1)).toBe(true);
    expect(sounds).toEqual(['gui_actscroll']);
    expect(signalled).toHaveLength(2);
  });

  it.each([['LBL_TARGET0', true], ['BTN_TARGET0', true], ['BTN_TARGETUP0', true], ['LBL_ACTION1', false], ['BTN_ACTIONDOWN1', false]])('the wheel over %s steps it', (name, isTarget) => {
    const step = jest.spyOn(ActionMenuManager, 'stepSlot').mockReturnValue(true);
    const controls = Object.create(IngameControls.prototype) as any;
    controls.MenuGetActiveUIElements = () => [{ name, isVisible: () => true }];
    controls.cycleHoveredActionMenu(-1);
    expect(step).toHaveBeenCalledWith(isTarget, isTarget ? 0 : 1, -1);
    step.mockRestore();
  });
});

it('the feedback line fades over the second half of its five seconds', () => {
  ActionMenuManager.showFeedback(1, 5);
  expect(ActionMenuManager.getFeedbackOpacity()).toBe(1);
  ActionMenuManager.updateFeedback(2.5);
  expect(ActionMenuManager.getFeedbackOpacity()).toBeCloseTo(1);
  ActionMenuManager.updateFeedback(1.25);
  expect(ActionMenuManager.getFeedbackOpacity()).toBeCloseTo(0.5);
});
