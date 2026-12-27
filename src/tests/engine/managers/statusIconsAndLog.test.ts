/**
 * The icons that flash after a status update, and what the dialog log keeps.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { UIIconTimerType } from '@engine/enums/engine/UIIconTimerType';
import { DialogMessageManager } from '@engine/managers/DialogMessageManager';
import { StatusSummaryManager } from '@engine/managers/StatusSummaryManager';
import { UINotificationManager } from '@engine/managers/UINotificationManager';
import { StatusUpdate } from '@engine/rules/StatusSummary';
import { GameState } from '@engine/runtime/GameState';
import { DialogMessageEntry } from '@engine/world/DialogMessageEntry';

const state = GameState as any;
let flashed: UIIconTimerType[];
let panelOn: boolean;

beforeEach(() => {
  flashed = [];
  panelOn = false;
  state.GameKey = GameEngineType.KOTOR;
  state.isLoadingSave = false;
  state.TLKManager = { GetStringById: () => ({ Value: '' }) };
  state.TwoDAManager = { datatables: new Map() };
  state.PartyManager = { party: [] };
  state.NWScript = { Load: (): undefined => undefined };
  state.FeedbackMessageManager = { GetFeedbackTypeEnabled: () => panelOn };
  state.MenuManager = { MenuStatusSummary: { open(){}, setRows(){} } };
  state.UINotificationManager = { EnableUINotificationIconType: (type: UIIconTimerType) => flashed.push(type) };
  StatusSummaryManager.Reset();
});

const show = (...updates: [StatusUpdate, number][]) => {
  flashed = [];
  updates.forEach(([type, value]) => StatusSummaryManager.UpdateStatus(type, value));
  StatusSummaryManager.Show();
  return flashed;
};

describe('status icons', () => {
  it.each([true, false])('flash only the side that gained more (panel shown: %s)', (shown) => {
    panelOn = shown;
    expect(show([StatusUpdate.DARK_SIDE, -5], [StatusUpdate.LIGHT_SIDE, 2])).toEqual([UIIconTimerType.DARK_SHIFT]);
    expect(show([StatusUpdate.DARK_SIDE, -2], [StatusUpdate.LIGHT_SIDE, 5])).toEqual([UIIconTimerType.LIGHT_SHIFT]);
    expect(show([StatusUpdate.DARK_SIDE, -3], [StatusUpdate.LIGHT_SIDE, 3])).toEqual([]);
  });

  it('flash for credits that came to nothing only beside the panel', () => {
    expect(show([StatusUpdate.CREDITS, 50], [StatusUpdate.CREDITS, -50])).toEqual([]);
    panelOn = true;
    expect(show([StatusUpdate.CREDITS, 50], [StatusUpdate.CREDITS, -50])).toEqual([UIIconTimerType.CREDITS_RECEIVED]);
  });

  it("put TSL's alignment visual on the party's leader", () => {
    state.GameKey = GameEngineType.TSL;
    state.GameEffectFactory = { EffectVisualEffect: class { setCreator(){} setInt(){} } };
    const leader = { addEffect: jest.fn() }, player = { addEffect: jest.fn() };
    state.PartyManager = { party: [leader, player], Player: player };
    show([StatusUpdate.LIGHT_SIDE, 5]);
    expect(leader.addEffect).toHaveBeenCalledTimes(1);
    expect(player.addEffect).not.toHaveBeenCalled();
  });

  it('last four seconds, and replace the icon they share a place with', () => {
    const icons = UINotificationManager;
    icons.EnableUINotificationIconType(UIIconTimerType.LIGHT_SHIFT);
    icons.EnableUINotificationIconType(UIIconTimerType.PLOT_XP_RECEIVED);
    expect([icons.LightShiftTimer, icons.PlotXPReceivedTimer]).toEqual([4, 4]);
    icons.EnableUINotificationIconType(UIIconTimerType.DARK_SHIFT);
    icons.EnableUINotificationIconType(UIIconTimerType.STEALTH_XP_RECEIVED);
    expect([icons.LightShiftTimer, icons.DarkShiftTimer]).toEqual([0, 4]);
    expect([icons.PlotXPReceivedTimer, icons.StealthXPReceivedTimer]).toEqual([0, 4]);
  });
});

it('the dialog log leaves out lines without text', () => {
  DialogMessageManager.ClearEntries();
  DialogMessageManager.AddEntry(new DialogMessageEntry('Bastila', ''));
  DialogMessageManager.AddEntry(new DialogMessageEntry('Bastila', 'Wait.'));
  expect(DialogMessageManager.Entries.map((entry) => entry.message)).toEqual(['Wait.']);
});
