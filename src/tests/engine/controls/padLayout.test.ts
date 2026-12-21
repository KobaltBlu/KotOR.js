/**
 * Switch-style pads: family detection, button layout, glyphs.
 * @jest-environment node
 */
import { beforeAll, describe, expect, it } from '@jest/globals';

class FakeGamepad {
  id = 'Core (Plus) Wired Controller (Vendor: 20d6 Product: a711)';
  index = 0;
  connected = true;
  mapping = '';
  buttons: { pressed: boolean; value: number }[] = Array.from({ length: 14 }, () => ({ pressed: false, value: 0 }));
  axes: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 3.2857141494750977];
}

beforeAll(() => {
  (globalThis as any).Gamepad = FakeGamepad;
});

import { GamePad } from '@engine/controls/GamePad';
import { detectPadFamily, glyphName, glyphSvg, resolvePadFamily } from '@engine/controls/gamepad-glyphs';
import { padLayout, slotOfButton } from '@engine/controls/padLayout';

/** Raw button order the Core (Plus) pad was seen to send, by label. */
const RAW = { Y: 0, B: 1, A: 2, X: 3, L: 4, R: 5, ZL: 6, ZR: 7, MINUS: 8, PLUS: 9, LS: 10, RS: 11, HOME: 12, CAPTURE: 13 };

function press(gp: FakeGamepad, raw: number, pad: GamePad){
  gp.buttons[raw] = { pressed: true, value: 1 };
  pad.updateState(1 / 60);
}

describe('Switch-style family', () => {
  it('detects Nintendo and licensed Switch pads', () => {
    for(const id of [
      'Core (Plus) Wired Controller (Vendor: 20d6 Product: a711)',
      'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)',
      'Joy-Con L+R (Vendor: 057e Product: 200e)',
      'HORIPAD S (Vendor: 0f0d Product: 00c1)',
    ]){
      expect(detectPadFamily(id)).toBe('nintendo');
    }
  });

  it('leaves other PowerA and HORI pads alone', () => {
    expect(detectPadFamily('PowerA Xbox Series X Controller (Vendor: 20d6 Product: 2009)')).toBe('xbox');
    expect(detectPadFamily('HORI Fighting Commander (Vendor: 0f0d Product: 0085)')).toBe('xbox');
  });

  it('can be forced with glyph setting 3', () => {
    expect(resolvePadFamily('Xbox Wireless Controller', 3)).toBe('nintendo');
  });

  it('names and draws Switch buttons', () => {
    expect(['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'back', 'start'].map((b) => glyphName(b as any, 'nintendo')))
      .toEqual(['A', 'B', 'X', 'Y', 'L', 'R', 'ZL', 'ZR', 'Minus', 'Plus']);
    expect(glyphSvg('lt', 'nintendo')).toContain('>ZL<');
    expect(glyphSvg('start', 'nintendo')).toContain('M12 7.5v9');
    expect(glyphSvg('back', 'nintendo')).not.toContain('M12 7.5v9');
    // Letters are not Xbox-coloured.
    expect(glyphSvg('a', 'nintendo')).not.toContain('#5fb846');
  });
});

describe('padLayout', () => {
  it('reads the raw Switch order by label', () => {
    const layout = padLayout(new FakeGamepad());
    expect(layout.kind).toBe('nintendo-raw');
    expect(layout.slots.slice(0, 4)).toEqual([RAW.A, RAW.B, RAW.X, RAW.Y]);
    expect(layout.slots.slice(12, 16)).toEqual([-1, -1, -1, -1]);
    expect(layout.slots[16]).toBe(RAW.HOME);
    expect(slotOfButton(layout, RAW.CAPTURE)).toBe(-1);
  });

  it('swaps A/B and X/Y on standard-mapped Switch pads', () => {
    const layout = padLayout({ id: 'Pro Controller (Vendor: 057e)', mapping: 'standard', buttons: new Array(17) });
    expect(layout.kind).toBe('nintendo-standard');
    expect(layout.slots.slice(0, 5)).toEqual([1, 0, 3, 2, 4]);
  });

  it('leaves other pads standard', () => {
    expect(padLayout({ id: 'Xbox Wireless Controller', mapping: 'standard', buttons: new Array(17) }).kind).toBe('standard');
    expect(padLayout({ id: 'Generic (Vendor: 1234)', mapping: '', buttons: new Array(14) }).kind).toBe('standard');
  });
});

describe('GamePad with the Core (Plus) pad', () => {
  function setup(){
    const pad = new GamePad();
    const gp = new FakeGamepad();
    pad.setGamePad(gp as unknown as Gamepad);
    pad.updateState(1 / 60);
    return { pad, gp };
  }

  it('confirms with A and cancels with B', () => {
    const { pad, gp } = setup();
    expect(pad.family).toBe('nintendo');
    press(gp, RAW.A, pad);
    expect(pad.button_a.pressed).toBe(true);
    expect(pad.button_y.down).toBe(false);
    press(gp, RAW.B, pad);
    expect(pad.button_b.pressed).toBe(true);
  });

  it('reads X, Y, shoulders, triggers, minus and plus by label', () => {
    const { pad, gp } = setup();
    press(gp, RAW.X, pad);
    expect(pad.button_x.down).toBe(true);
    press(gp, RAW.Y, pad);
    expect(pad.button_y.down).toBe(true);
    press(gp, RAW.ZR, pad);
    expect(pad.trigger_r.value).toBe(1);
    press(gp, RAW.MINUS, pad);
    expect(pad.button_back.down).toBe(true);
    press(gp, RAW.PLUS, pad);
    expect(pad.button_start.down).toBe(true);
  });

  it('never reads Home or Capture as the D-pad', () => {
    const { pad, gp } = setup();
    // Even if the hat were not found, buttons 12 / 13 are not D-pad buttons here.
    pad.dpad.reset();
    gp.axes[9] = 0;
    press(gp, RAW.HOME, pad);
    press(gp, RAW.CAPTURE, pad);
    expect([pad.button_d_up.down, pad.button_d_down.down]).toEqual([false, false]);
  });

  it('reads the D-pad from the hat with the values the pad sends', () => {
    const { pad, gp } = setup();
    const seen: string[] = [];
    for(const v of [-1, -0.4285714030265808, 0.14285719394683838, 0.7142857313156128]){
      gp.axes[9] = v;
      pad.updateState(1 / 60);
      seen.push(['up', 'right', 'down', 'left'].filter((d) => (pad as any)[`button_d_${d}`].down).join());
    }
    expect(seen).toEqual(['up', 'right', 'down', 'left']);
  });

  it('goes back to the standard layout for a different pad', () => {
    const { pad } = setup();
    const xbox = new FakeGamepad();
    xbox.id = 'Xbox Wireless Controller (Vendor: 045e)';
    xbox.mapping = 'standard';
    xbox.buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    pad.setGamePad(xbox as unknown as Gamepad);
    expect(pad.button_a.buttonIndex).toBe(0);
    expect(pad.button_d_up.buttonIndex).toBe(12);
  });
});
