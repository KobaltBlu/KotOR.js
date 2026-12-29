/**
 * Start (Menu) toggles pause on a controller, the same action Space runs; Back does what Escape does.
 * @jest-environment node
 */
import { beforeAll, describe, expect, it } from '@jest/globals';

class FakeGamepad {
  id = 'Test Pad';
  index = 0;
  connected = true;
  buttons: { pressed: boolean; value: number }[] = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  axes: number[] = [0, 0, 0, 0];
}

beforeAll(() => {
  (globalThis as any).Gamepad = FakeGamepad;
});

import { KeyMapAction } from '@core/enums/controls/KeyMapAction';
import { KeyMapper } from '@engine/controls/KeyMapper';
import { GamePad } from '@engine/controls/GamePad';
import { computePrompts } from '@engine/controls/GamepadPrompts';

describe('controller pause', () => {
  it('binds Start to the pause toggle, Back to Escape and the bumpers to targets', () => {
    const actions = KeyMapper.Actions as any;
    actions[KeyMapAction.Pause1] = { gamepadInput: undefined };
    for(const action of [KeyMapAction.GUI, KeyMapAction.SelectPrev, KeyMapAction.SelectNext]) actions[action] = { gamepadInput: undefined };
    const pad = new GamePad();
    KeyMapper.BindGamepad(pad);
    expect(actions[KeyMapAction.Pause1].gamepadInput).toBe(pad.button_start);
    expect(actions[KeyMapAction.GUI].gamepadInput).toBe(pad.button_back);
    expect(actions[KeyMapAction.SelectPrev].gamepadInput).toBe(pad.button_bumper_l);
    expect(actions[KeyMapAction.SelectNext].gamepadInput).toBe(pad.button_bumper_r);
  });

  it('the in-game prompt bar shows Start as Pause and Back as Options', () => {
    const label = (button: string) => computePrompts({ screen: 'ingame' }).find((p) => p.button === button)?.label;
    expect([label('start'), label('back')]).toEqual(['Pause', 'Options']);
  });
});

import { keyTokenText, padKeyName, setPadTextFamily } from '@engine/controls/padKeyName';

describe('key tokens in game text', () => {
  const pause = { character: 'Space', gamepadInput: { label: 'BACK' } };

  it('read as the key while the keyboard is in use', () => {
    setPadTextFamily(undefined);
    expect(keyTokenText(pause)).toBe('Space');
  });

  it('read as the bound pad button while the pad is in use', () => {
    setPadTextFamily('xbox');
    expect(keyTokenText(pause)).toBe('View');
    setPadTextFamily('playstation');
    expect(keyTokenText(pause)).toBe('Create');
    setPadTextFamily(undefined);
  });

  it('fall back to the key when the action has no pad button', () => {
    setPadTextFamily('xbox');
    expect(keyTokenText({ character: 'Space' })).toBe('Space');
    expect(padKeyName({ label: 'L_STICK_X' }, 'xbox')).toBeUndefined();
    setPadTextFamily(undefined);
  });
});

import { glyphName, isDualShock4 } from '@engine/controls/gamepadGlyphs';

describe('PS4 Back button name', () => {
  const ds4Chrome = 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)';
  const ds4Firefox = '054c-05c4-Wireless Controller';
  const dualSense = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';

  it('recognises a DualShock 4 by Sony product id or name', () => {
    expect(isDualShock4(ds4Chrome)).toBe(true);
    expect(isDualShock4(ds4Firefox)).toBe(true);
    expect(isDualShock4('DUALSHOCK 4 Wireless Controller')).toBe(true);
    expect(isDualShock4(dualSense)).toBe(false);
    expect(isDualShock4('Xbox Wireless Controller')).toBe(false);
  });

  it('calls Back Share on PS4, Create on PS5, View on Xbox', () => {
    expect(glyphName('back', 'playstation', ds4Chrome)).toBe('Share');
    expect(glyphName('back', 'playstation', dualSense)).toBe('Create');
    expect(glyphName('back', 'playstation')).toBe('Create');
    expect(glyphName('back', 'xbox', ds4Chrome)).toBe('View');
    expect(glyphName('start', 'playstation', ds4Chrome)).toBe('Options');
  });

  it('the pause banner token reads Share with a PS4 pad', () => {
    setPadTextFamily('playstation', ds4Chrome);
    expect(keyTokenText({ character: 'Space', gamepadInput: { label: 'BACK' } })).toBe('Share');
    setPadTextFamily(undefined);
  });
});
