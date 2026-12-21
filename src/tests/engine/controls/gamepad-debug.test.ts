/**
 * Debug console controller helpers.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const ini: Record<string, any> = {};
const fakeState: any = {
  iniConfig: {
    getProperty: (k: string) => ini[k],
    setProperty: (k: string, v: any) => { ini[k] = v; },
    save: () => {},
  },
  controls: { controllerHidesCursor: true, touchInputActive: false },
};

jest.mock('@engine/runtime/GameState', () => ({ GameState: fakeState }));

import { GamePad } from '@engine/controls/GamePad';
import {
  diffPadInputs,
  padInputActions,
  describeGamepadsForConsole,
  getGamepadDebugSnapshot,
  padButtonName,
  rumbleActivePad,
  selectActivePad,
  setGlyphOverride,
  setPromptsEnabled,
  setSimulatedPad,
  INI_CONTROLLER_GLYPHS,
} from '@engine/controls/gamepad-debug';

function pad(index: number, id: string, extra: any = {}){
  return {
    index, id, connected: true, mapping: 'standard',
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    axes: [0, 0, 0, 0],
    ...extra,
  };
}

let pads: any[] = [];

beforeEach(() => {
  for(const k of Object.keys(ini)) delete ini[k];
  pads = [];
  (globalThis as any).navigator = { getGamepads: () => pads };
  GamePad.setSimulatedFamily(undefined);
  GamePad.CurrentGamePadIndex = -1;
  GamePad.CurrentGamePad = undefined;
});

describe('gamepad debug helpers', () => {
  it('reports no pads', () => {
    const snap = getGamepadDebugSnapshot();
    expect(snap.supported).toBe(true);
    expect(snap.pads).toHaveLength(0);
    expect(snap.active).toBeUndefined();
    expect(describeGamepadsForConsole(snap)[1]).toMatch(/No pad seen yet/);
  });

  it('reads the active pad with dead zones and names', () => {
    const p = pad(0, 'Xbox Wireless Controller');
    p.buttons[0] = { pressed: true, value: 1 };
    p.buttons[7] = { pressed: true, value: 0.5 };
    p.axes = [0.1, 0, 1, 0];
    pads = [p];
    GamePad.CurrentGamePadIndex = 0;
    const snap = getGamepadDebugSnapshot();
    expect(snap.active?.family).toBe('xbox');
    expect(snap.active?.leftStick).toEqual({ x: 0, y: 0 });
    expect(snap.active?.rightStick.x).toBeCloseTo(1);
    expect(snap.active?.rightTrigger).toBe(0.5);
    expect(snap.active?.buttons.filter((b) => b.pressed).map((b) => b.name)).toEqual(['A', 'RT']);
    expect(snap.padIsActiveInput).toBe(true);
  });

  it('uses the glyph setting for button names', () => {
    pads = [pad(0, 'Xbox Wireless Controller')];
    GamePad.CurrentGamePadIndex = 0;
    setGlyphOverride(2);
    expect(ini[INI_CONTROLLER_GLYPHS]).toBe(2);
    const snap = getGamepadDebugSnapshot();
    expect(snap.active?.shownFamily).toBe('playstation');
    expect(snap.active?.buttons[0].name).toBe('Cross');
    expect(padButtonName(16, 'playstation')).toBe('PS');
    expect(padButtonName(20, 'xbox')).toBe('Button 20');
  });

  it('switches the active pad only to a connected one', () => {
    pads = [pad(0, 'a'), pad(1, 'DualSense Wireless Controller')];
    expect(selectActivePad(1)).toBe(true);
    expect(GamePad.CurrentGamePadIndex).toBe(1);
    expect(getGamepadDebugSnapshot().active?.family).toBe('playstation');
    expect(selectActivePad(5)).toBe(false);
    expect(GamePad.CurrentGamePadIndex).toBe(1);
  });

  it('toggles prompts', () => {
    expect(getGamepadDebugSnapshot().promptsEnabled).toBe(true);
    setPromptsEnabled(false);
    expect(getGamepadDebugSnapshot().promptsEnabled).toBe(false);
  });

  it('rumbles only when the pad supports it', async () => {
    const playEffect = jest.fn(async (..._args: any[]) => 'complete');
    pads = [pad(0, 'a', { vibrationActuator: { playEffect } })];
    GamePad.CurrentGamePadIndex = 0;
    expect(await rumbleActivePad(9999, 2, -1)).toBe(true);
    expect(playEffect).toHaveBeenCalledWith('dual-rumble', { startDelay: 0, duration: 5000, strongMagnitude: 1, weakMagnitude: 0 });
    pads = [pad(0, 'a')];
    expect(await rumbleActivePad()).toBe(false);
  });

  it('simulates an idle pad the game reads as connected', () => {
    class FakeGamepad {}
    (globalThis as any).Gamepad = FakeGamepad;
    pads = [pad(0, 'Xbox Wireless Controller')];
    setSimulatedPad('playstation');
    const active = GamePad.pollActive();
    expect(active).toBeInstanceOf(FakeGamepad);
    expect(active?.index).toBe(GamePad.SIMULATED_PAD_INDEX);
    const snap = getGamepadDebugSnapshot();
    expect(snap.simulatedFamily).toBe('playstation');
    expect(snap.padIsActiveInput).toBe(true);
    expect(snap.pads.map((p) => p.index)).toEqual([0, GamePad.SIMULATED_PAD_INDEX]);
    expect(snap.active?.family).toBe('playstation');
    expect(snap.active?.buttons.some((b) => b.pressed)).toBe(false);

    // Picking a real pad turns the simulation off.
    expect(selectActivePad(0)).toBe(true);
    expect(GamePad.simulatedFamily).toBeUndefined();
    expect(GamePad.pollActive()?.index).toBe(0);
    delete (globalThis as any).Gamepad;
  });

  it('turning the simulation off drops the simulated pad', () => {
    setSimulatedPad('xbox');
    GamePad.pollActive();
    setSimulatedPad(undefined);
    expect(GamePad.CurrentGamePadIndex).toBe(-1);
    expect(GamePad.pollActive()).toBeUndefined();
  });
});

describe('input inspector', () => {
  it('maps every standard index the game uses to its action', () => {
    const { buttons, axes } = padInputActions(new GamePad());
    expect(buttons.get(0)).toMatch(/Confirm/);
    expect(buttons.get(3)).toMatch(/Quick menu/);
    expect(buttons.get(6)).toBe('Previous target');
    expect(buttons.get(9)).toBe('Options menu');
    expect(buttons.get(12)).toMatch(/D-pad up/);
    expect(buttons.get(15)).toMatch(/D-pad right/);
    expect(buttons.has(16)).toBe(false);
    expect([...buttons.keys()].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(axes.get(0)).toMatch(/Move/);
    expect(axes.get(3)).toMatch(/Camera/);
    expect(axes.size).toBe(4);
  });

  it('moves the D-pad actions to the hat axis', () => {
    const { buttons, axes } = padInputActions(new GamePad(), { kind: 'hat', axis: 9 });
    expect(buttons.has(12)).toBe(false);
    expect(axes.get(9)).toBe('D-pad (hat)');
  });

  it('adds the axis pair alongside buttons 12-15', () => {
    const { buttons, axes } = padInputActions(new GamePad(), { kind: 'axes', xAxis: 6, yAxis: 7 });
    expect(buttons.get(12)).toMatch(/D-pad up/);
    expect(axes.get(6)).toBe('D-pad left / right');
    expect(axes.get(7)).toBe('D-pad up / down');
  });

  it('shows a hat D-pad with its raw value and direction', () => {
    const p = pad(0, 'Core (Plus) Wired Controller (Vendor: 20d6 Product: a711)', { mapping: '', axes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 3.2857141494750977] });
    pads = [p];
    GamePad.CurrentGamePadIndex = 0;
    let snap = getGamepadDebugSnapshot();
    expect(snap.active?.dpadSourceText).toBe('hat on axis 9');
    expect(snap.active?.axisStates[9]).toEqual({ index: 9, value: 3.2857141494750977, action: 'D-pad (hat)', hat: 'neutral' });
    expect(snap.active?.buttons[12].action).toBe('');
    // The Core (Plus) is a Switch-style pad, so its buttons are named by label.
    expect(snap.active?.buttons.map((b) => b.name)).toEqual(
      ['Y', 'B', 'A', 'X', 'L', 'R', 'ZL', 'ZR', 'Minus', 'Plus', 'LS', 'RS', 'Home', 'Capture', 'Button 14', 'Button 15', 'Button 16']);
    expect(snap.active?.buttons[2].action).toMatch(/Confirm/);
    expect(snap.active?.layoutText).toMatch(/Switch-style/);
    p.axes[9] = 0.7142857;
    snap = getGamepadDebugSnapshot();
    expect(snap.active?.axisStates[9].hat).toBe('left');
    expect(snap.active?.dpadHeld).toEqual({ up: false, down: false, left: true, right: false });
  });

  it('logs presses, releases and axis moves', () => {
    const buttons = [0, 1].map((i) => ({ index: i, name: `B${i}`, pressed: false, value: 0, action: i ? '' : 'Confirm' }));
    const axisStates = [{ index: 0, value: 0, action: 'Move' }, { index: 1, value: 3.29, action: 'D-pad (hat)', hat: 'neutral' }];
    // The first reading sets the baseline and logs nothing.
    let r = diffPadInputs(undefined, undefined, buttons, axisStates);
    expect(r.events).toEqual([]);

    buttons[0] = { ...buttons[0], pressed: true, value: 1 };
    axisStates[0] = { ...axisStates[0], value: 0.1 };
    axisStates[1] = { ...axisStates[1], value: -1, hat: 'up' };
    r = diffPadInputs([false, false], r.axes, buttons, axisStates);
    expect(r.events).toEqual([
      { kind: 'press', index: 0, value: 1, action: 'Confirm' },
      { kind: 'axis', index: 0, value: 0.1, action: 'Move', hat: undefined },
      { kind: 'axis', index: 1, value: -1, action: 'D-pad (hat)', hat: 'up' },
    ]);

    // Small stick drift is not logged and the baseline stays put.
    axisStates[0] = { ...axisStates[0], value: 0.2 };
    r = diffPadInputs([true, false], r.axes, buttons, axisStates);
    expect(r.events).toEqual([]);
    expect(r.axes[0]).toBe(0.1);

    buttons[0] = { ...buttons[0], pressed: false, value: 0 };
    r = diffPadInputs([true, false], r.axes, buttons, axisStates);
    expect(r.events).toEqual([{ kind: 'release', index: 0, value: 0, action: 'Confirm' }]);
  });
});

describe('unknown non-standard pad', () => {
  it('names buttons by number', () => {
    pads = [pad(0, 'Generic USB Joystick (Vendor: 1234)', { mapping: '' })];
    GamePad.CurrentGamePadIndex = 0;
    const snap = getGamepadDebugSnapshot();
    expect(snap.active?.buttons[0].name).toBe('Button 0');
    expect(snap.active?.layoutText).toBe('standard');
  });
});
