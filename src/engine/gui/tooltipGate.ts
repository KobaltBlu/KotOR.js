/**
 * What the mouse has done since the game started, for the tooltips: a press
 * holds them back until the pointer reaches another control, and the wheel
 * starts their wait again.
 */
export class TooltipGate {
  static presses = 0;
  static wheelTurns = 0;

  static onPress(): void {
    TooltipGate.presses++;
  }

  static onWheel(): void {
    TooltipGate.wheelTurns++;
  }
}
