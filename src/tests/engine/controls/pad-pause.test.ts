/**
 * Back (View) toggles pause on a controller, the same action Space runs.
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
  it('binds Back to the pause toggle and leaves Start on Options', () => {
    const actions = KeyMapper.Actions as any;
    actions[KeyMapAction.Pause1] = { gamepadInput: undefined };
    actions[KeyMapAction.Options] = { gamepadInput: undefined };
    const pad = new GamePad();
    KeyMapper.BindGamepad(pad);
    expect(actions[KeyMapAction.Pause1].gamepadInput).toBe(pad.button_back);
    expect(actions[KeyMapAction.Options].gamepadInput).toBe(pad.button_start);
  });

  it('the in-game prompt bar shows Back as Pause', () => {
    const back = computePrompts({ screen: 'ingame' }).find((p) => p.button === 'back');
    expect(back?.label).toBe('Pause');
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
