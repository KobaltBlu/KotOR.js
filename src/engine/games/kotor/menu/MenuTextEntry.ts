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

  private onCancel?: () => void;

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(skipInit);
    const box = this.EDITBOX as GUIEditBox | undefined;
    if(!box) return;
    box.typeable = TYPEABLE;
    box.pasteable = true;
    this.BTN_CANCEL.addEventListener('click', () => this.onCancel?.());
  }

  private onPaste = (e: ClipboardEvent): void => {
    if(this.manager.activeGUIElement !== this.EDITBOX) return;
    const text = [...e.clipboardData?.getData('text') ?? ''].map((c) => /\s/.test(c) ? ' ' : c).filter((c) => c === ' ' || TYPEABLE.test(c)).join('');
    this.EDITBOX.setText(this.EDITBOX.getValue() + text);
    e.preventDefault();
  };

  show() {
    super.show();
    window.addEventListener('paste', this.onPaste);
  }

  hide() {
    super.hide();
    window.removeEventListener('paste', this.onPaste);
  }

  ask(title: string, value: string, maxLength: number, onDone: (text: string) => void, onCancel?: () => void): void {
    this.open();
    this.onSave = onDone;
    this.onCancel = onCancel;
    this.LBL_TITLE?.setText(title);
    this.EDITBOX.setMaxLength(maxLength);
    this.EDITBOX.setText(value);
    if(isOnScreenKeyboardWanted()) this.openVirtualKeyboard(this.EDITBOX);
  }
}
