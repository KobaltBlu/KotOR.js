/**
 * When a tooltip shows and what it says: a second under a still pointer,
 * held back by a press, started again by the wheel, off in free look, and
 * naming the key its action is on now.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 'KOTOR', Mode: 1,
    MenuManager: { pulseOpacity: 1, MenuToolTip: { showToolTip: jest.fn(), hide: jest.fn() } },
    guiAudioEmitter: { playSoundFireAndForget: jest.fn() },
  },
}));
jest.mock('@engine/controls', () => ({
  Mouse: { positionViewport: { x: 0, y: 0 } },
  KeyMapper: { Actions: { map: { language0: 63 }, unbound: { language0: 0 } } },
}));
jest.mock('@engine/loaders', () => ({ TextureLoader: {} }));

import { GameState } from '@engine/runtime/GameState';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { GUIControl } from '@engine/gui/GUIControl';
import { GUICheckBox } from '@engine/gui/GUICheckBox';
import { GUIProtoItem } from '@engine/gui/GUIProtoItem';
import { TooltipGate } from '@engine/gui/tooltipGate';

const gs = GameState as any;
const shown = gs.MenuManager.MenuToolTip.showToolTip as jest.Mock;

function control(proto: object = GUIControl.prototype, more: object = {}){
  const c = Object.create(proto) as any;
  const u = () => ({ value: 1 });
  Object.assign(c, {
    children: [], borderAlpha: 1, tooltipText: 'Map', tooltipVisible: false, disableHover: false, mouseOver: false,
    border: { pulsing: 0 }, highlight: { pulsing: 0 },
    text: { pulsing: 0, color: { r: 1, g: 1, b: 1 }, material: { uniforms: { opacity: u(), diffuse: { value: { set: () => {} } } } } },
    chrome: { material: { uniforms: { edgeOpacity: u(), fillOpacity: u(), opacity: u(), hovered: { value: 0 } } } },
    setTextColor: () => {}, syncChromeEnableFlags: () => {}, applyChromeHoverState: jest.fn(),
    processEventListener: jest.fn(), isClickable: () => true, updateCBVisualState: () => {},
  }, more);
  return c;
}

const wait = (c: any, seconds: number) => { for(let i = 0; i < seconds * 10; i++) c.update(0.1); };

beforeEach(() => {
  shown.mockClear();
  gs.guiAudioEmitter.playSoundFireAndForget.mockClear();
  gs.Mode = EngineMode.INGAME;
});

describe('tooltips', () => {
  it('show after a second under the pointer', () => {
    const c = control();
    c.onHoverIn();
    wait(c, 0.8);
    expect(shown).not.toHaveBeenCalled();
    wait(c, 0.5);
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it.each([['in play', EngineMode.INGAME], ['in a menu', EngineMode.GUI]])('wait the same second on the first control and the next one, %s', (_where, mode) => {
    gs.Mode = mode;
    for(const c of [control(), control()]){
      shown.mockClear();
      c.onHoverIn();
      wait(c, 0.8);
      expect(shown).not.toHaveBeenCalled();
      wait(c, 0.4);
      expect(shown).toHaveBeenCalledTimes(1);
      c.onHoverOut();
      c.update(0.1);
    }
  });

  it('wait a second whatever the INI has for TooltipDelay Sec', () => {
    const read = jest.fn(() => '5');
    gs.iniConfig = { getProperty: read };
    const c = control();
    c.onHoverIn();
    wait(c, 1.3);
    delete gs.iniConfig;
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it('stay away after a press until the pointer comes back', () => {
    const c = control();
    c.onHoverIn();
    wait(c, 1.3);
    TooltipGate.onPress();
    wait(c, 5);
    expect(c.tooltipVisible).toBe(false);
    c.onHoverOut();
    wait(c, 0.1);
    c.onHoverIn();
    wait(c, 1.3);
    expect(c.tooltipVisible).toBe(true);
  });

  it('wait again after the wheel turns, which lets a pressed list row show its own', () => {
    const plain = control();
    const row = control(GUIControl.prototype, { list: { shouldHoverSelect: () => true } });
    for(const c of [plain, row]){
      c.onHoverIn();
      wait(c, 1.3);
    }
    TooltipGate.onWheel();
    for(const c of [plain, row]){
      wait(c, 0.8);
      expect(c.tooltipVisible).toBe(false);
      wait(c, 0.5);
      expect(c.tooltipVisible).toBe(true);
    }
    TooltipGate.onPress();
    TooltipGate.onWheel();
    wait(plain, 4);
    wait(row, 4);
    expect([plain.tooltipVisible, row.tooltipVisible]).toEqual([false, true]);
  });

  it('show at once while the tooltip key is held', () => {
    const c = control();
    c.onHoverIn();
    TooltipGate.instant = true;
    wait(c, 0.1);
    TooltipGate.instant = false;
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it('are off in free look, which does not count towards the wait', () => {
    const c = control();
    c.onHoverIn();
    wait(c, 0.5);
    gs.Mode = EngineMode.FREELOOK;
    wait(c, 5);
    expect(shown).not.toHaveBeenCalled();
    gs.Mode = EngineMode.INGAME;
    wait(c, 0.3);
    expect(shown).not.toHaveBeenCalled();
    wait(c, 0.8);
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it('name the key the action is on, if any', () => {
    expect(control(GUIControl.prototype, { keymapAction: 'map' }).getTooltip()).toBe('Map : M');
    expect(control(GUIControl.prototype, { keymapAction: 'unbound' }).getTooltip()).toBe('Map');
    expect(control().getTooltip()).toBe('Map');
  });

  it('show on check boxes, whose text alone pulses', () => {
    const c = control(GUICheckBox.prototype);
    c.onHoverIn();
    expect(c.runtimePulseEdge).toBeFalsy();
    gs.MenuManager.pulseOpacity = 0.4;
    c.update(0.1);
    gs.MenuManager.pulseOpacity = 1;
    expect(c.chrome.material.uniforms.edgeOpacity.value).toBe(1);
    expect(c.text.material.uniforms.opacity.value).toBe(0.4);
    wait(c, 1.3);
    expect(c.tooltipVisible).toBe(true);
  });
});

describe('rows of a list picked by clicking', () => {
  it('do not light up under the pointer', () => {
    const list = { shouldHoverSelect: () => false };
    const row = control(GUIProtoItem.prototype, { list, parent: list });
    row.onHoverIn();
    expect(row.applyChromeHoverState).not.toHaveBeenCalled();
    expect(gs.guiAudioEmitter.playSoundFireAndForget).not.toHaveBeenCalled();
    expect(row.mouseOver).toBe(true);
    row.onHoverOut();
    expect(row.applyChromeHoverState).not.toHaveBeenCalled();
    expect(row.mouseOver).toBe(false);
  });
});
