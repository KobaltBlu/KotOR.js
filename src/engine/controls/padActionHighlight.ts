/**
 * Whether the pad's chosen HUD action button needs its highlight put back.
 *
 * Mouse or keyboard input clears the highlight while the choice stays, so A
 * still uses that action. Once the pad is driving again the button is lit
 * again, so the player can see what A will do.
 *
 * @file padActionHighlight.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface PadActionHighlightState {
  /** Chosen action slot, or -1 for none. */
  selectedIndex: number;
  /** The pad is the input in use (not mouse, keyboard or touch). */
  padActive: boolean;
  /** In game, with the HUD as the current menu. */
  hudCurrent: boolean;
  /** The chosen slot's button is on screen. */
  buttonShown: boolean;
  /** The chosen slot's button is already lit and selected. */
  buttonLit: boolean;
}

export function shouldRestorePadActionHighlight(state: PadActionHighlightState): boolean {
  return state.selectedIndex >= 0
    && state.padActive
    && state.hudCurrent
    && state.buttonShown
    && !state.buttonLit;
}

/** HUD button for an action slot: target actions above the target, self actions in the corner. */
export function actionPanelButtonName(slot: { isTarget: boolean; index: number }): string {
  return slot.isTarget ? `BTN_TARGET${slot.index}` : `BTN_ACTION${slot.index}`;
}
