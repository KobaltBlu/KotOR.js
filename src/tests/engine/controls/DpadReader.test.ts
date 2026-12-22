/**
 * D-pad on buttons, on a hat axis, or on an axis pair.
 * @jest-environment node
 */
import { beforeAll, describe, expect, it } from '@jest/globals';

class FakeGamepad {
  id = 'Generic USB Joystick (Vendor: 20d6 Product: 2009)';
  index = 0;
  connected = true;
  mapping = '';
  buttons: { pressed: boolean; value: number }[] = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  axes: number[] = [0, 0, 0, 0];
}

beforeAll(() => {
  (globalThis as any).Gamepad = FakeGamepad;
});

import { GamePad } from '@engine/controls/GamePad';
import { DpadReader, hatDirection, hatStep, hatStepName, readDpad } from '@engine/controls/DpadReader';

const HAT_REST = 3.2857141494750977;
const hatValue = (step: number) => -1 + step * 2 / 7;

function hatPad(axisCount = 10, hatAxis = 9): FakeGamepad {
  const p = new FakeGamepad();
  p.axes = Array.from({ length: axisCount }, () => 0);
  p.axes[hatAxis] = HAT_REST;
  return p;
}

describe('hat values', () => {
  it('reads all eight steps clockwise from up', () => {
    const names = Array.from({ length: 8 }, (_, i) => hatStepName(hatValue(i)));
    expect(names).toEqual(['up', 'up-right', 'right', 'down-right', 'down', 'down-left', 'left', 'up-left']);
    expect(hatDirection(hatValue(1))).toEqual({ up: true, down: false, left: false, right: true });
    expect(hatDirection(hatValue(6))).toEqual({ up: false, down: false, left: true, right: false });
  });

  it('accepts the float noise browsers report', () => {
    expect(hatStep(-0.7142857313156128)).toBe(1);
    expect(hatStep(0.14285719394683838)).toBe(4);
  });

  it('reads the resting values and values between steps as nothing held', () => {
    for(const v of [HAT_REST, 1.2857142857, 0, Number.NaN]){
      expect(hatStep(v)).toBe(-1);
      expect(hatDirection(v)).toEqual({ up: false, down: false, left: false, right: false });
    }
  });
});

describe('DpadReader', () => {
  it('uses buttons 12-15 on standard pads, even with a hat-like axis', () => {
    const p = hatPad();
    p.mapping = 'standard';
    expect(new DpadReader().observe(p as any)).toEqual({ kind: 'buttons' });
  });

  it('finds a hat axis from its resting value', () => {
    const p = hatPad();
    const reader = new DpadReader();
    expect(reader.observe(p as any)).toEqual({ kind: 'hat', axis: 9 });
    // Once found it stays found while a direction is held.
    p.axes[9] = hatValue(4);
    expect(reader.read(p as any)).toEqual({
      source: { kind: 'hat', axis: 9 },
      state: { up: false, down: true, left: false, right: false },
    });
  });

  it('finds a hat on another axis', () => {
    const p = hatPad(8, 5);
    expect(new DpadReader().observe(p as any)).toEqual({ kind: 'hat', axis: 5 });
  });

  it('ignores sticks and triggers resting at -1', () => {
    const p = new FakeGamepad();
    p.axes = [0, 0, -1, 0, 0, -1];
    expect(new DpadReader().observe(p as any)).toEqual({ kind: 'buttons' });
  });

  it('uses axes 6 / 7 when they rest at 0 and only read -1, 0 or 1', () => {
    const p = new FakeGamepad();
    p.axes = [0, 0, -1, 0, 0, -1, 0, 0];
    const reader = new DpadReader();
    expect(reader.observe(p as any)).toEqual({ kind: 'axes', xAxis: 6, yAxis: 7 });
    p.axes[6] = -1;
    p.axes[7] = 1;
    expect(reader.read(p as any).state).toEqual({ up: false, down: true, left: true, right: false });
  });

  it('keeps buttons 12-15 working alongside the axis pair', () => {
    const p = new FakeGamepad();
    p.axes = [0, 0, 0, 0, 0, 0, 0, 0];
    p.buttons[12].pressed = true;
    expect(new DpadReader().read(p as any).state.up).toBe(true);
  });

  it('rules the axis pair out once it reads an analog value', () => {
    const p = new FakeGamepad();
    p.axes = [0, 0, 0, 0, 0, 0, 0, 0];
    const reader = new DpadReader();
    reader.observe(p as any);
    p.axes[6] = 0.37;
    expect(reader.observe(p as any)).toEqual({ kind: 'buttons' });
    p.axes[6] = 0;
    expect(reader.observe(p as any)).toEqual({ kind: 'buttons' });
  });

  it('starts over for a different pad', () => {
    const reader = new DpadReader();
    reader.observe(hatPad() as any);
    const other = new FakeGamepad();
    other.id = 'Other pad';
    expect(reader.observe(other as any)).toEqual({ kind: 'buttons' });
  });

  it('reads a pad with too few buttons as nothing held', () => {
    const p = new FakeGamepad();
    p.buttons = p.buttons.slice(0, 12);
    expect(readDpad(p as any, { kind: 'buttons' })).toEqual({ up: false, down: false, left: false, right: false });
  });
});

describe('GamePad D-pad from a hat axis', () => {
  it('presses, repeats and releases the D-pad inputs', () => {
    const pad = new GamePad();
    const gp = hatPad();
    pad.setGamePad(gp as unknown as Gamepad);
    pad.updateState(1 / 60);
    expect(pad.dpadSource).toEqual({ kind: 'hat', axis: 9 });
    expect(pad.button_d_up.down).toBe(false);

    gp.axes[9] = hatValue(0);
    pad.updateState(1 / 60);
    expect(pad.button_d_up.pressed).toBe(true);
    expect(pad.button_d_up.down).toBe(true);

    let presses = 0;
    for(let i = 0; i < 120; i++){
      pad.updateState(1 / 60);
      if(pad.button_d_up.pressed) presses++;
    }
    expect(presses).toBeGreaterThan(1);

    gp.axes[9] = hatValue(2);
    pad.updateState(1 / 60);
    expect(pad.button_d_up.down).toBe(false);
    expect(pad.button_d_right.pressed).toBe(true);

    gp.axes[9] = HAT_REST;
    pad.updateState(1 / 60);
    expect(pad.button_d_right.down).toBe(false);
  });

  it('does not read hat-pad buttons 12 / 13 as the D-pad', () => {
    const pad = new GamePad();
    const gp = hatPad();
    gp.buttons[12].pressed = true;
    pad.setGamePad(gp as unknown as Gamepad);
    pad.updateState(1 / 60);
    expect(pad.button_d_up.down).toBe(false);
  });

  it('still reads standard pads from buttons 12-15', () => {
    const pad = new GamePad();
    const gp = new FakeGamepad();
    gp.mapping = 'standard';
    gp.buttons[15].pressed = true;
    pad.setGamePad(gp as unknown as Gamepad);
    pad.updateState(1 / 60);
    expect(pad.dpadSource).toEqual({ kind: 'buttons' });
    expect(pad.button_d_right.pressed).toBe(true);
  });
});
