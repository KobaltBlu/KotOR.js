import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

let stored: { bindings: Record<string, string> } = { bindings: {} };
jest.mock('@apps/forge/settings/forgeKeybindingSettings', () => ({ forgeKeybindingSettings: { get: () => stored } }));

import { registerCommand, resetForgeCommands, getCommand } from '@apps/forge/commands/forgeCommands';
import { commandWithKeybinding, eventMatchesKeybinding, keybindingFor, keybindingFromEvent, keybindingProblem } from '@apps/forge/commands/forgeKeybindings';
import { ApplicationEnvironment } from '@core/enums/ApplicationEnvironment';
import { ApplicationProfile } from '@core/utility/ApplicationProfile';

const press = (key: string, code: string, mods: Partial<KeyboardEvent> = {}) =>
  ({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods }) as KeyboardEvent;

describe('shortcuts the user can change', () => {
  beforeEach(() => {
    stored = { bindings: {} };
    resetForgeCommands();
    registerCommand({ id: 'close', title: 'Close', category: 'File', keybinding: 'Mod+W', browserKeybinding: 'Alt+W', run: () => undefined });
    registerCommand({ id: 'save', title: 'Save', category: 'File', keybinding: 'Mod+Shift+S', run: () => undefined });
  });
  afterEach(() => { ApplicationProfile.ENV = ApplicationEnvironment.BROWSER; });

  test('a browser tab gets the keys the browser leaves free', () => {
    ApplicationProfile.ENV = ApplicationEnvironment.BROWSER;
    expect(keybindingFor(getCommand('close')!)).toBe('Alt+W');
    expect(keybindingProblem('Mod+W')).toMatch(/browser/);
    ApplicationProfile.ENV = ApplicationEnvironment.ELECTRON;
    expect(keybindingFor(getCommand('close')!)).toBe('Mod+W');
    expect(keybindingProblem('Mod+W')).toBeUndefined();
  });

  test('the user\'s own choice wins, and an empty one means none', () => {
    stored = { bindings: { close: 'F4', save: '' } };
    expect(keybindingFor(getCommand('close')!)).toBe('F4');
    expect(keybindingFor(getCommand('save')!)).toBeUndefined();
    expect(commandWithKeybinding('f4')?.id).toBe('close');
  });

  test('finds who has a shortcut however it is spelled', () => {
    expect(commandWithKeybinding('Shift+Ctrl+s')?.id).toBe('save');
  });

  test('what is recorded matches the same keys later', () => {
    for (const event of [
      press('∑', 'KeyW', { altKey: true }),
      press('!', 'Digit1', { ctrlKey: true, shiftKey: true }),
      press(',', 'Comma', { ctrlKey: true }),
      press('\\', 'Backslash', { metaKey: true }),
      press(' ', 'Space', { ctrlKey: true }),
      press('F9', 'F9'),
    ]) {
      const keys = keybindingFromEvent(event) as string;
      expect(eventMatchesKeybinding(event, keys)).toBe(true);
    }
    expect(keybindingFromEvent(press('Control', 'ControlLeft', { ctrlKey: true }))).toBeUndefined();
  });

  test('plain letters and editing keys are refused', () => {
    expect(keybindingProblem('Q')).toBeDefined();
    expect(keybindingProblem('Mod+Z')).toBeDefined();
    expect(keybindingProblem('Mod+C')).toBeDefined();
    expect(keybindingProblem('F2')).toBeUndefined();
  });
});
