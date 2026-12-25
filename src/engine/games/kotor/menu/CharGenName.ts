import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUILabel, GUIButton, GUIEditBox } from "@engine/gui";
import type { VirtualKeyboardRequest } from "@engine/gui/keyboard/MenuVirtualKeyboard";

/** "You must specify a name." */
const TLK_NAME_REQUIRED = 42360;

/**
 * CharGenName class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CharGenName.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CharGenName extends GameMenu {

  MAIN_TITLE_LBL: GUILabel;
  SUB_TITLE_LBL: GUILabel;
  NAME_BOX_EDIT: GUIEditBox;
  END_BTN: GUIButton;
  BTN_RANDOM: GUIButton;
  BTN_BACK: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'name';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      // Names are at most 18 characters.
      this.NAME_BOX_EDIT.setMaxLength(18);

      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });

      this.END_BTN.addEventListener('click', (e) => {
        e.stopPropagation();
        this.acceptName();
      });

      // Enter in the name box is the same as Done.
      this.addEventListener('keydown', (e: KeyboardEvent) => {
        if(e.key !== 'Enter') return;
        e.preventDefault?.();
        this.acceptName();
      });

      this.BTN_RANDOM.addEventListener('click', (e) => {
        e.stopPropagation();
        this.NAME_BOX_EDIT.setText(GameState.CharGenManager.generateRandomName());
      });
      resolve();
    });
  }

  /** Done: an empty name is refused with a notice; trailing spaces are dropped. */
  acceptName() {
    const name = String(this.NAME_BOX_EDIT.getValue() ?? '').replace(/ +$/, '');
    if(!String(this.NAME_BOX_EDIT.getValue() ?? '').length){
      this.manager.InGameConfirm.fromStringRef(TLK_NAME_REQUIRED);
      this.manager.InGameConfirm.open();
      return;
    }
    GameState.CharGenManager.setCreatureName(name);
    // Only the panel this name was opened from moves on.
    const panel = this.manager.CharGenMain?.childMenu;
    if(panel === this.manager.CharGenQuickPanel){
      this.manager.CharGenQuickPanel.nameCreationCompleted();
    }else if(panel === this.manager.CharGenCustomPanel){
      this.manager.CharGenCustomPanel.nameCreationCompleted();
    }
    this.manager.CharGenMain?.updateAttributes?.();
    this.close();
  }

  /** Enter is handled by the name box, wherever the focus is. */
  ownsMenuKey(e: KeyboardEvent): boolean {
    return e.key === 'Enter';
  }

  show() {
    super.show();
    this.NAME_BOX_EDIT.setText(GameState.CharGenManager.selectedCreature.getName());
    this.manager.activeGUIElement = this.NAME_BOX_EDIT;
    this.selectedControl = this.NAME_BOX_EDIT;
    // With a pad or touch, the name is typed on the on-screen keyboard.
    this.openVirtualKeyboard(this.NAME_BOX_EDIT);
  }

  virtualKeyboardRequest(box: GUIEditBox): VirtualKeyboardRequest {
    return {
      target: box,
      onDone: () => this.acceptName(),
      onRandom: () => GameState.CharGenManager.generateRandomName(),
    };
  }
  

  /** Y rolls a random name. */
  triggerControllerYPress() {
    this.BTN_RANDOM?.click();
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'y', this.BTN_RANDOM);
    return glyphs;
  }

}
