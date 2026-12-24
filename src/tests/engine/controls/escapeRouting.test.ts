/**
 * Escape goes to the top popup before the menu under it.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { KeyMapAction } from '@core/enums/controls/KeyMapAction';
import { KeyMapper } from '@engine/controls/KeyMapper';
import { IngameControls } from '@engine/controls/IngameControls';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { GameState } from '@engine/runtime/GameState';

const popup = (accepts = true): any => ({ acceptsPadInput: accepts, isVisible: () => true, triggerEscapePress: jest.fn() });

let pressEscape: () => void;
let menu: any;
let options: any;

beforeEach(() => {
  const actions: any = {};
  for(const key of Object.values(KeyMapAction)) actions[key as any] = { setProcessor(fn: any) { this.run = fn; } };
  (KeyMapper as any).Actions = actions;
  jest.spyOn(KeyMapper, 'BindKeyboard').mockImplementation(() => {});
  jest.spyOn(KeyMapper, 'BindGamepad').mockImplementation(() => {});
  const controls: any = Object.create(IngameControls.prototype);
  controls.initKeys();
  pressEscape = () => actions[KeyMapAction.GUI].run({ keyboardInput: { pressed: true } });
  menu = { triggerEscapePress: jest.fn() };
  options = { open: jest.fn() };
  (GameState as any).MenuManager = { activeModals: [], GetCurrentMenu: () => menu, MenuOptions: options };
});

describe('Escape', () => {
  it.each([EngineMode.GUI, EngineMode.INGAME])('answers the top popup and nothing else (mode %s)', (mode) => {
    const under = popup();
    const top = popup();
    (GameState as any).Mode = mode;
    (GameState as any).MenuManager.activeModals = [under, top];
    pressEscape();
    expect(top.triggerEscapePress).toHaveBeenCalledTimes(1);
    expect(under.triggerEscapePress).not.toHaveBeenCalled();
    expect(menu.triggerEscapePress).not.toHaveBeenCalled();
    expect(options.open).not.toHaveBeenCalled();
  });

  it('skips popups that take no input', () => {
    const bark = popup(false);
    (GameState as any).MenuManager.activeModals = [bark];
    (GameState as any).Mode = EngineMode.GUI;
    pressEscape();
    expect(menu.triggerEscapePress).toHaveBeenCalledTimes(1);
    (GameState as any).Mode = EngineMode.INGAME;
    pressEscape();
    expect(options.open).toHaveBeenCalledTimes(1);
    expect(bark.triggerEscapePress).not.toHaveBeenCalled();
  });
});
