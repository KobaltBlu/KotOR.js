import { GameMenu } from "@engine/gui";
import type { GUILabel, GUIButton, GUIEditBox } from "@engine/gui";
import type { VirtualKeyboardRequest } from "@engine/gui/keyboard/MenuVirtualKeyboard";
import { isOnScreenKeyboardWanted } from "@engine/controls/padActiveInput";
import { ModuleSaveTable } from "@engine/save/ModuleSaveTable";
import { GameState } from "@engine/runtime/GameState";

/**
 * MenuSaveName class.
 *
 * The box that asks for a save's name, over the save screen.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuSaveName.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuSaveName extends GameMenu {

  BTN_OK: GUIButton;
  BTN_CANCEL: GUIButton;
  EDITBOX: GUIEditBox;
  LBL_TITLE: GUILabel;

  onSave: ((name: string) => void) | undefined;

  constructor(){
    super();
    this.isOverlayGUI = true;
    this.gui_resref = 'savename';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;

    // The layout parks the box at its spot on the 640x480 canvas, but the menu
    // draws it centered on its own size. Zero that origin so mouse hit tests
    // land on the buttons as drawn (same as the other centered dialogs).
    if(this.tGuiPanel){
      this.tGuiPanel.extent.left = 0;
      this.tGuiPanel.extent.top = 0;
    }
    return new Promise<void>((resolve) => {
      // Names are up to 16 characters (the edit box's default).

      this.BTN_OK.addEventListener('click', () => {
        this.acceptSaveName();
      });
      this._button_a = this.BTN_OK;

      this.BTN_CANCEL.addEventListener('click', () => {
        this.onSave = undefined;
        this.close();
      });
      this._button_b = this.BTN_CANCEL;

      this.addEventListener('keydown', (e: KeyboardEvent) => {
        if(e.key === 'Enter'){
          this.acceptSaveName();
          e.preventDefault?.();
        }
      });

      resolve();
    });
  }

  /** OK or Enter saves under the name typed, even a blank one. */
  protected acceptSaveName(): void {
    const name = String(this.EDITBOX.getValue?.() ?? '').trim();
    const cb = this.onSave;
    this.onSave = undefined;
    this.close();
    if(typeof cb === 'function'){
      cb(name);
    }
  }

  /** Enter is handled by the name box, wherever the focus is. */
  ownsMenuKey(e: KeyboardEvent): boolean {
    return e.key === 'Enter';
  }

  show() {
    super.show();
    this.manager.activeGUIElement = this.EDITBOX;
    this.selectedControl = this.EDITBOX;
  }

  /**
   * Open for a save. With a pad or touch, a new save starts named after the
   * area and the on-screen keyboard opens, so Start saves straight away.
   */
  openFor(name: string){
    this.open();
    const keyboard = isOnScreenKeyboardWanted();
    this.EDITBOX?.setText?.(name || (keyboard ? MenuSaveName.currentAreaName() : ''));
    if(keyboard && this.EDITBOX) this.openVirtualKeyboard(this.EDITBOX);
  }

  /** Name of the area the party is in, as the save list shows it. */
  static currentAreaName(): string {
    const module = GameState.module;
    if(!module) return '';
    let name = '';
    try{ name = ModuleSaveTable.getAreaNameForModule(module.filename) || ''; }catch(e){ name = ''; }
    if(!name){
      try{ name = module.area?.areaName?.getValue?.() || ''; }catch(e){ name = ''; }
    }
    return String(name).trim();
  }

  virtualKeyboardRequest(box: GUIEditBox): VirtualKeyboardRequest {
    return { target: box, onDone: () => this.acceptSaveName() };
  }

  /** Cancelling the name box is silent. */
  protected getBackSound(): string {
    return '';
  }

  close() {
    this.onSave = undefined;
    super.close();
  }

}
