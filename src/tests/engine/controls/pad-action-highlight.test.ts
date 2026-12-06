/**
 * The pad's chosen HUD action stays lit, so the player can see what A does.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { actionPanelButtonName, shouldRestorePadActionHighlight, type PadActionHighlightState } from '@engine/controls/padActionHighlight';

const lost: PadActionHighlightState = {
  selectedIndex: 4,
  padActive: true,
  hudCurrent: true,
  buttonShown: true,
  buttonLit: false,
};

describe('pad action highlight', () => {
  it('lights the chosen action again once the pad is back in use', () => {
    expect(shouldRestorePadActionHighlight(lost)).toBe(true);
  });

  it('leaves it alone when it is already lit', () => {
    expect(shouldRestorePadActionHighlight({ ...lost, buttonLit: true })).toBe(false);
  });

  it('waits while the mouse, keyboard or touch is in use', () => {
    expect(shouldRestorePadActionHighlight({ ...lost, padActive: false })).toBe(false);
  });

  it('does nothing with no action chosen, off the HUD, or with the button hidden', () => {
    expect(shouldRestorePadActionHighlight({ ...lost, selectedIndex: -1 })).toBe(false);
    expect(shouldRestorePadActionHighlight({ ...lost, hudCurrent: false })).toBe(false);
    expect(shouldRestorePadActionHighlight({ ...lost, buttonShown: false })).toBe(false);
  });

  it('names the HUD button for a slot', () => {
    expect(actionPanelButtonName({ isTarget: true, index: 0 })).toBe('BTN_TARGET0');
    expect(actionPanelButtonName({ isTarget: false, index: 2 })).toBe('BTN_ACTION2');
  });
});
