/**
 * A press beside a slider's thumb moves it one step; only the thumb drags.
 * The slider and its layout are the real ones, with the 240 pixel bar and
 * 8 pixel thumb of the sound options.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { GUISlider } from '@engine/gui/GUISlider';
import { GUIControlType } from '@core/enums/gui/GUIControlType';
import { createGuiControlStruct } from '@engine/gui/guiControlSchema';
import { GFFField } from '@core/resource/GFFField';
import { GFFDataType } from '@core/enums/resource/GFFDataType';

(GameState as any).TLKManager = { TLKStrings: [] };
const play = jest.fn();
const mouse = { x: 0, y: 12 };

function makeSlider(maxValue = 100){
  const struct = createGuiControlStruct({ type: GUIControlType.Slider, width: 240, height: 24, includeTypeNests: false });
  struct.addField(new GFFField(GFFDataType.INT, 'MAXVALUE', maxValue));
  const menu = { width: 640, height: 480, scale: 1, gameStringParse: (s: string) => s } as any;
  const slider = new GUISlider(menu, struct, undefined as any, false);
  slider.getPanelLocalMouse = () => mouse;
  slider.setValue(0.5);
  play.mockClear();
  return slider;
}

const pressAt = (slider: GUISlider, x: number) => { mouse.x = x; slider.processEventListener('mouseDown', [{ stopPropagation(){} }]); };
const moveTo = (slider: GUISlider, x: number) => { mouse.x = x; slider.processEventListener('mouseMove', []); };
const release = (slider: GUISlider) => slider.processEventListener('mouseUp', [{}]);

describe('slider presses', () => {
  beforeEach(() => {
    (GameState as any).guiAudioEmitter = { playSoundFireAndForget: play };
    (GameState as any).controls = undefined;
  });

  it('steps one hundredth towards the press, with one sound', () => {
    const slider = makeSlider();
    pressAt(slider, 200);
    moveTo(slider, 210);
    release(slider);
    expect(slider.value).toBeCloseTo(0.51);
    pressAt(slider, 10);
    pressAt(slider, 10);
    expect(slider.value).toBeCloseTo(0.49);
    expect(play.mock.calls).toEqual([['gui_scroll'], ['gui_scroll'], ['gui_scroll']]);
  });

  it('stays quiet at the end of the bar', () => {
    const slider = makeSlider();
    slider.setValue(1);
    slider.stepValue(1);
    expect(slider.value).toBe(1);
    expect(play).not.toHaveBeenCalled();
  });

  it('drags from the thumb in whole steps, and stops on release', () => {
    const slider = makeSlider();
    pressAt(slider, 120);
    expect(slider.value).toBe(0.5);
    moveTo(slider, 61);
    expect(slider.value).toBe(0.25);
    moveTo(slider, 900);
    expect(slider.value).toBe(1);
    moveTo(slider, 60);
    release(slider);
    moveTo(slider, 200);
    expect(slider.value).toBe(0.25);
    expect(play).not.toHaveBeenCalled();
  });

  it('has no click of its own, so letting go makes no click sound', () => {
    const slider = makeSlider();
    expect(slider.eventListeners['click']).toHaveLength(0);
    expect(slider.isClickable()).toBe(true);
  });

  it('saves the step it shows', () => {
    const setProperty = jest.fn();
    (GameState as any).iniConfig = { setProperty, getProperty: () => 28 };
    const slider = makeSlider();
    slider.iniProperty = 'Sound Options.Music Volume';
    slider.setValue(0.28);
    slider.stepValue(1);
    expect(setProperty).toHaveBeenLastCalledWith('Sound Options.Music Volume', 29);
  });

  it('moves one stop at a time when it has fewer', () => {
    const slider = makeSlider(4);
    pressAt(slider, 230);
    expect(slider.value).toBe(0.75);
  });

  it('has a thumb as long as its picture along the bar and as wide as the bar across it', () => {
    const slider = makeSlider() as any;
    slider.thumbImage = { width: 16, height: 16 };
    slider.setHorizontal();
    expect([slider.thumb.width, slider.thumb.height]).toEqual([16, 24]);
    slider.setVertical();
    expect([slider.thumb.width, slider.thumb.height]).toEqual([240, 16]);
    slider.thumbImage = { width: 999, height: 999 };
    slider.setHorizontal();
    expect([slider.thumb.width, slider.thumb.height]).toEqual([240, 24]);
  });

  it('has a thumb that glows under the pointer in both games', () => {
    const slider = makeSlider() as any;
    (GameState as any).MenuManager = { pulseOpacity: 0.4 };
    const glow = (game: GameEngineType, hover: boolean) => {
      (GameState as any).GameKey = game;
      slider.hover = hover;
      slider.update(0.1);
      return slider.thumb.sprite.sprite.opacity;
    };
    expect([glow(GameEngineType.TSL, true), glow(GameEngineType.TSL, false), glow(GameEngineType.KOTOR, true), glow(GameEngineType.KOTOR, false)]).toEqual([0.4, 1, 0.4, 1]);
  });

  it('takes hold anywhere under a finger', () => {
    (GameState as any).controls = { touchInputActive: true };
    const slider = makeSlider();
    pressAt(slider, 24);
    expect(slider.value).toBe(0.1);
  });
});
