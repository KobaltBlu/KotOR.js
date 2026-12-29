/**
 * A highlighted button's text pulses while its frame stays steady, and a
 * border told to pulse leaves the text alone.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'KOTOR', MenuManager: { pulseOpacity: 0.4 }, guiAudioEmitter: { playSoundFireAndForget: () => {} } },
}));

// The controls and list rows pull in the whole engine, and none of it is needed here.
jest.mock('@engine/controls', () => ({ Mouse: {} }));
jest.mock('@engine/loaders', () => ({ TextureLoader: {} }));

import { GameState } from '@engine/runtime/GameState';
import { GUIControl } from '@engine/gui/GUIControl';
import { GUIButton } from '@engine/gui/GUIButton';
import { GUIProtoItem } from '@engine/gui/GUIProtoItem';
import { GUIControlType } from '@core/enums/gui/GUIControlType';
import { GameEngineType } from '@core/enums/engine';

function control(proto: object){
  const c = Object.create(proto) as any;
  const uniforms = () => ({ edgeOpacity: { value: 1 }, fillOpacity: { value: 1 }, opacity: { value: 1 }, hovered: { value: 0 } });
  Object.assign(c, {
    children: [], borderAlpha: 1, tooltipText: '', disableSelection: false, disableHover: false,
    border: { pulsing: 0 }, highlight: { pulsing: 0 },
    text: { pulsing: 0, color: { r: 1, g: 1, b: 1 }, material: { uniforms: { opacity: { value: 1 }, diffuse: { value: null } } } },
    chrome: { material: { uniforms: uniforms() } },
    defaultHighlightColor: { r: 1, g: 1, b: 0 }, defaultColor: { r: 0, g: 0, b: 1 },
    setTextColor: () => {}, syncChromeEnableFlags: () => {}, applyChromeHoverState: () => {},
    processEventListener: () => {}, setTooltipVisible: () => {}, isClickable: () => true,
    pulsing: false,
  });
  return c;
}

const shown = (c: any) => {
  c.update(0);
  const u = c.chrome.material.uniforms;
  return { text: c.text.material.uniforms.opacity.value, edge: u.edgeOpacity.value, fill: u.fillOpacity.value };
};

describe('text pulse', () => {
  it('runs while a button is highlighted, and stops after', () => {
    const b = control(GUIButton.prototype);
    b.onHoverIn();
    expect(shown(b)).toEqual({ text: 0.4, edge: 1, fill: 1 });
    b.onHoverOut();
    expect(shown(b)).toEqual({ text: 1, edge: 1, fill: 1 });
  });

  it('stops on a button that is disabled while highlighted', () => {
    const b = control(GUIButton.prototype);
    b.onHoverIn();
    b.disableSelection = true;
    expect(shown(b)).toEqual({ text: 1, edge: 1, fill: 1 });
  });

  it('is left alone by a pulsing border', () => {
    const c = control(GUIControl.prototype);
    c.setPulsingAlpha(true, true, false);
    expect(shown(c)).toEqual({ text: 1, edge: 0.4, fill: 1 });
  });

  it('can run without the frame', () => {
    const c = control(GUIControl.prototype);
    c.setTextPulsing(true);
    expect(shown(c)).toEqual({ text: 0.4, edge: 1, fill: 1 });
  });
});

describe('text of the selected list row', () => {
  const pulses = (game: string, type: number) => {
    (GameState as any).GameKey = game;
    const row = Object.create(GUIProtoItem.prototype) as any;
    row.list = { getProtoItemType: () => type };
    return row.pulsesSelectedText();
  };

  it('pulses on button rows in both games, and on text rows only in TSL', () => {
    expect(pulses(GameEngineType.KOTOR, GUIControlType.Button)).toBe(true);
    expect(pulses(GameEngineType.KOTOR, GUIControlType.ProtoItem)).toBe(false);
    expect(pulses(GameEngineType.KOTOR, GUIControlType.Label)).toBe(false);
    expect(pulses(GameEngineType.TSL, GUIControlType.Button)).toBe(true);
    expect(pulses(GameEngineType.TSL, GUIControlType.ProtoItem)).toBe(true);
  });
});
