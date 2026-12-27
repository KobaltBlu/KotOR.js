/**
 * Key names follow the key number in use, also after a restart.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { TLKManager } from '@core/managers/TLKManager';
import { ApplicationProfile } from '@core/utility/ApplicationProfile';
import { KeyMapper, Keymap } from '@engine/controls/KeyMapper';
import { keyDisplayName } from '@engine/controls/keyNames';
import { KeyMapAction } from '@core/enums/controls/KeyMapAction';

beforeEach(() => {
  ApplicationProfile.GameKey = GameEngineType.KOTOR;
  TLKManager.TLKStrings = { 48144: { Value: 'None Set' }, 48724: { Value: 'None Set (TSL)' } } as any;
});

describe('keyDisplayName', () => {
  it('names keys as Windows does', () => {
    const names = [87, 31, 89, 43, 30, 9, 24, 29, 20, 11, 86, 51, 76, 88, 95, 97, 98, 102].map(keyDisplayName);
    expect(names).toEqual(['Space', 'Esc', 'Caps Lock', 'F5', 'Tab', 'Up', 'Shift', 'Right Ctrl', 'Num 0', 'Num 1', '0', 'A', 'Z', 'Num Enter', '=', '[', ']', '\\']);
    expect(keyDisplayName(0)).toBe('None Set');
  });

  it('uses TSL\'s own words for Escape and Space', () => {
    ApplicationProfile.GameKey = GameEngineType.TSL;
    expect([31, 87, 89, 43].map(keyDisplayName)).toEqual(['Escape', 'Spacebar', 'Caps Lock', 'F5']);
    expect(keyDisplayName(0)).toBe('None Set (TSL)');
  });
});

describe('a key changed in an earlier session', () => {
  it('is named in the key list and in game texts', () => {
    const quests = Keymap.From2DA({ __rowlabel: 'action214', language0: '62', character: 'L', name: 'Quests' });
    const map = Keymap.From2DA({ __rowlabel: 'action215', language0: '63', character: 'M', name: 'Map' });
    KeyMapper.ACTIONS_ALL = [quests, map];
    for(const action of Object.values(KeyMapAction)) (KeyMapper.Actions as any)[action] ??= new Keymap();
    const keyboard = { action: new Proxy({}, { get: (_, code) => ({ code }) }) };
    KeyMapper.BindKeyboard(keyboard as any, { getProperty: () => ({ action214: 43 }) } as any);
    quests.beginEditSession();
    map.beginEditSession();
    expect([quests.editCharacter, quests.character]).toEqual(['F5', 'F5']);
    expect([map.editCharacter, map.character]).toEqual(['M', 'M']);
  });
});
