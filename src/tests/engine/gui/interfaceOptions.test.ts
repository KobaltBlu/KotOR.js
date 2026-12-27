/**
 * Feedback options that change the interface.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { FeedbackOption } from '@engine/enums/engine/FeedbackOption';
import { fontForSize, menuButtonsHidden, tooltipsEnabled } from '@engine/gui/interfaceOptions';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;
let on: Set<FeedbackOption>;

beforeEach(() => {
  on = new Set([FeedbackOption.EnableToolTips]);
  gs.GameKey = GameEngineType.KOTOR;
  gs.FeedbackMessageManager = { GetFeedbackTypeEnabled: (option: FeedbackOption) => on.has(option) };
});

describe('interface options', () => {
  it('picks the small or the large picture of a font', () => {
    expect(fontForSize('fnt_d16x16')).toBe('fnt_d16x16b');
    on.add(FeedbackOption.UseSmallFonts);
    expect(fontForSize('fnt_d16x16b')).toBe('fnt_d16x16a');
    expect(fontForSize('dialogfont16x16')).toBe('dialogfont16x16a');
    on.delete(FeedbackOption.UseSmallFonts);
    expect(fontForSize('fnt_d16x16a')).toBe('fnt_d16x16b');
    expect(fontForSize('dialogfont16x16a')).toBe('dialogfont16x16b');
    expect(fontForSize('dialogfont10x10')).toBe('dialogfont10x10b');
  });

  it('leaves the second game and other fonts alone', () => {
    on.add(FeedbackOption.UseSmallFonts);
    expect(fontForSize('fnt_console')).toBe('fnt_console');
    gs.GameKey = GameEngineType.TSL;
    expect(fontForSize('dialogfont16x16b')).toBe('dialogfont16x16b');
    expect(fontForSize('fnt_d16x16')).toBe('fnt_d16x16b');
    expect(fontForSize('dialogfont16x16')).toBe('dialogfont16x16b');
    expect(fontForSize('dialogfont32x32')).toBe('dialogfont32x32b');
  });

  it('follows the tooltip and menu button options', () => {
    expect(tooltipsEnabled()).toBe(true);
    expect(menuButtonsHidden()).toBe(false);
    on.delete(FeedbackOption.EnableToolTips);
    on.add(FeedbackOption.HideQuickMenuButtons);
    expect(tooltipsEnabled()).toBe(false);
    expect(menuButtonsHidden()).toBe(true);
  });
});
