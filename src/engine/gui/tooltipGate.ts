/**
 * What the mouse has done since the game started, for the tooltips: a press
 * holds them back until the pointer reaches another control, and the wheel
 * starts their wait again. While the tooltip key is held they do not wait.
 */
export class TooltipGate {
  static presses = 0;
  static wheelTurns = 0;
  static instant = false;

  static onPress(): void {
    TooltipGate.presses++;
  }

  static onWheel(): void {
    TooltipGate.wheelTurns++;
  }
}
