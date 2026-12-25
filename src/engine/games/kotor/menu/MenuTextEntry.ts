import type { GUIEditBox } from "@engine/gui";
import { MenuSaveName } from "@engine/games/kotor/menu/MenuSaveName";
import { isOnScreenKeyboardWanted } from "@engine/controls/padActiveInput";

/** Everything the games' fonts and the on-screen keyboard have, but for the marks that start a text token. */
const TYPEABLE = /^[!-;=?-~]$/;

/**
 * MenuTextEntry class.
 *
 * Asks for one line of text, in the box that asks for a save's name.
 *
 * @file MenuTextEntry.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuTextEntry extends MenuSaveName {

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(skipInit);
    if(this.EDITBOX) (this.EDITBOX as GUIEditBox).typeable = TYPEABLE;
  }

  ask(title: string, value: string, maxLength: number, onDone: (text: string) => void): void {
    this.open();
    this.onSave = onDone;
    this.LBL_TITLE?.setText(title);
    this.EDITBOX.setMaxLength(maxLength);
    this.EDITBOX.setText(value);
    if(isOnScreenKeyboardWanted()) this.openVirtualKeyboard(this.EDITBOX);
  }
}
