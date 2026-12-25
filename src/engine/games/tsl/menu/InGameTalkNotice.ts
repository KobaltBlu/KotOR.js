import { InGameTalkNotice as K1_InGameTalkNotice } from "@engine/games/kotor/menu/InGameTalkNotice";

/**
 * InGameTalkNotice class (TSL box).
 *
 * @file InGameTalkNotice.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameTalkNotice extends K1_InGameTalkNotice {
  constructor(){
    super();
    this.gui_resref = 'barkbubble_p';
  }
}
