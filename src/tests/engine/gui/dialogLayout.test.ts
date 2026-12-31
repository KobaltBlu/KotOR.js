/**
 * Where a conversation's bars, line and replies sit on screen.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { dialogBarHeight, dialogPanelRect, dialogReplyListHeight, dialogTopTextRect } from '@engine/gui/dialogLayout';

describe('conversation layout', () => {
  it('leaves a 7:3 picture between the bars', () => {
    expect(dialogBarHeight(1920, 1080)).toBe(129);
    expect(dialogBarHeight(800, 600)).toBe(129);
    expect(dialogBarHeight(1024, 768)).toBe(165);
  });

  it('starts the bottom panel at the top of the bottom bar, 48 in from the sides', () => {
    for(const isTSL of [false, true]){
      expect(dialogPanelRect(1920, 1080, 32, isTSL, 1)).toEqual({ left: 48, top: 951, width: 1824, height: 100 });
      expect(dialogPanelRect(800, 600, 32, isTSL, 1)).toEqual({ left: 48, top: 471, width: 704, height: 100 });
    }
  });

  it('moves the panel up for a line taller than it', () => {
    expect(dialogPanelRect(800, 600, 160, false, 1)).toEqual({ left: 48, top: 411, width: 704, height: 160 });
  });

  it('keeps room for the panel where the bar is thin', () => {
    // 1280x720: the bar is 86 high.
    expect(dialogPanelRect(1280, 720, 16, false, 1).top).toBe(634);
    expect(dialogPanelRect(1280, 720, 16, true, 1).top).toBe(620);
    // 21:9 has no bars at all.
    expect(dialogPanelRect(2560, 1080, 16, false, 1).top).toBe(980);
  });

  it('repeats the line in the top bar, which grows to fit it', () => {
    expect(dialogTopTextRect(800, 600, 16)).toEqual({ left: 48, top: 36, width: 704, height: 88 });
    expect(dialogTopTextRect(800, 600, 128).height).toBe(128);
  });

  it('shows whole lines of the reply list', () => {
    expect(dialogReplyListHeight(98, 16, 1)).toBe(96);
  });

  it('makes the panel and the reply list larger with the text', () => {
    // Ultrawide: the panel is taller than the bar would be.
    expect(dialogPanelRect(2560, 1080, 28, true, 1.5)).toMatchObject({ top: 930, height: 150 });
    expect(dialogPanelRect(3440, 1440, 38, true, 2)).toMatchObject({ top: 1240, height: 200 });
    // 16:9: the bar has room for the taller panel.
    expect(dialogPanelRect(2560, 1440, 28, true, 1.5)).toMatchObject({ top: 1269, height: 150 });
    expect(dialogPanelRect(3840, 2160, 38, true, 2)).toMatchObject({ top: 1903, height: 200 });
    expect(dialogReplyListHeight(98, 38, 2)).toBe(190);
  });

  it('pushes the panel up for a line over 100 pixels at every text size', () => {
    expect(dialogPanelRect(3840, 2160, 114, true, 2)).toMatchObject({ top: 1889, height: 214 });
  });
});
