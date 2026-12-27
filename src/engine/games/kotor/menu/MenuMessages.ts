import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GameState } from "@engine/runtime/GameState";
import { GUIMessageItem } from "@engine/games/kotor/gui/GUIMessageItem";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton, GUIControl } from "@engine/gui";
import { FeebackMessageColor } from "@engine/enums/engine/FeedbackMessageColor";

/** The title reads "Journal - Dialog" or "Journal - Feedback". */
const TLK_JOURNAL = 1563;
const TLK_DIALOG = 371;
const TLK_FEEDBACK = 42167;
/** BTN_SHOW's text in each mode. */
const TLK_SHOW_DIALOG = 42142;
const TLK_SHOW_FEEDBACK = 42143;
/** The Messages tutorial, shown when the screen opens. */
const TUTORIAL_MESSAGES = 12;

type PadPress = 'a' | 'x' | 'y' | 'up';

/**
 * MenuMessages class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuMessages.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuMessages extends GameMenu {

  LB_MESSAGES: GUIListBox;
  LBL_MESSAGES: GUILabel;
  BTN_EXIT: GUIButton;
  LB_DIALOG: GUIListBox;
  BTN_SHOW: GUIButton;

  mode: number = 0;

  /** A hidden sequence of pad presses that posts "Punch it, Chewie!" and switches the camera's hyperspace mode on. */
  protected hsModeCheat: readonly PadPress[] = ['x', 'up', 'a', 'x'];
  hsModeCheatIdx = 0;

  constructor(){
    super();
    this.gui_resref = 'messages';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    for(const list of [this.LB_MESSAGES, this.LB_DIALOG]) if(list) list.scrollSound = false;
    this.messageLists().forEach((list) => this.setupMessageList(list));
    if(skipInit) return;
    this.childMenu = this.manager.MenuTop;
    return new Promise<void>((resolve, reject) => {
      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_EXIT;
      this.BTN_SHOW.addEventListener('click', (e) => {
        // The button stands for X, unless another pad button is what pressed it.
        if(!this.pressedByPad) this.noteCheatPress('x');
        if(this.mode == 0){
          this.mode = 1;
        }else{
          this.mode = 0;
        }
        this.updateListVisibility();
      });

      resolve();
    });
  }

  /** The lists on this screen that show message rows. */
  protected messageLists(): GUIListBox[] {
    return [this.LB_DIALOG, this.LB_MESSAGES];
  }

  /** Whether a click selects this list's rows, rather than pointing at them. */
  protected selectsOnClick(_list: GUIListBox): boolean {
    return true;
  }

  protected setupMessageList(list?: GUIListBox){
    if(!list) return;
    list.setProtoBuilder(GUIMessageItem);
    list.bitFlags.clipPartiallyVisibleItems = true;
    list.setVariableItemHeight(true);
    list.protoClickSelects = this.selectsOnClick(list);
  }

  /** Track the hidden sequence and fire it when it completes. */
  protected noteCheatPress(press: PadPress){
    const seq = this.hsModeCheat;
    if(press !== seq[this.hsModeCheatIdx]){
      this.hsModeCheatIdx = 0;
      if(press !== seq[0]) return;
    }
    this.hsModeCheatIdx++;
    if(this.hsModeCheatIdx < seq.length) return;

    this.hsModeCheatIdx = 0;
    // The message is stored scrambled: each character is shifted up by (i & 3).
    const encrypted = 'Pvpfh!kw,!Ekexkh!';
    let decoded = '';
    for(let i = 0; i < encrypted.length; i++){
      decoded += String.fromCharCode(encrypted.charCodeAt(i) - (i & 3));
    }
    GameState.FeedbackMessageManager.AddMessage(
      decoded,
      FeebackMessageColor.INFO,
      128
    );
    GameState.cameraHsMode = 1;
    this.show();
  }

  show() {
    super.show();
    this.manager.MenuTop.LBLH_MSG.onHoverIn();

    // Oldest first, with the newest message selected.
    const dlg_entries = GameState.DialogMessageManager.Entries.slice(0);
    this.LB_DIALOG.setItems(dlg_entries);
    if(dlg_entries.length > 0){
      this.LB_DIALOG.setSelectedControl(dlg_entries.length - 1, false);
    }

    const fb_entries = GameState.FeedbackMessageManager.Entries.slice(0);
    this.LB_MESSAGES.setItems(fb_entries);
    if(fb_entries.length > 0){
      this.LB_MESSAGES.setSelectedControl(fb_entries.length - 1, false);
    }

    this.updateListVisibility();
    GameState.TutorialManager?.showWindow?.(TUTORIAL_MESSAGES);
  }

  updateListVisibility(){
    this.LB_MESSAGES.hide();
    this.LB_DIALOG.hide();
    if(this.mode == 0){
      this.LB_DIALOG.show();
      this.BTN_SHOW.setText(GameState.TLKManager.GetStringById(TLK_SHOW_DIALOG).Value);
      this.setMessagesTitle(TLK_DIALOG);
    }else{
      this.LB_MESSAGES.show();
      this.BTN_SHOW.setText(GameState.TLKManager.GetStringById(TLK_SHOW_FEEDBACK).Value);
      this.setMessagesTitle(TLK_FEEDBACK);
    }
  }

  /** "Journal - " and the list on show. */
  private setMessagesTitle(suffixStrRef: number){
    const journal = GameState.TLKManager.GetStringById(TLK_JOURNAL)?.Value || '';
    const suffix = GameState.TLKManager.GetStringById(suffixStrRef)?.Value || '';
    this.LBL_MESSAGES.setText(`${journal} - ${suffix}`);
  }

  triggerControllerBumperLPress() {
    this.manager.MenuTop.BTN_ABI.click();
  }

  triggerControllerBumperRPress() {
    this.manager.MenuTop.BTN_JOU.click();
  }
  

  /** D-pad up / down switch the message filter. */
  triggerControllerDUpPress() {
    this.noteCheatPress('up');
    this.stepPadFilter(-1);
  }

  triggerControllerDDownPress() {
    this.stepPadFilter(1);
  }

  private pressedByPad = false;

  protected stepPadFilter(_step: number) {
    this.pressedByPad = true;
    this.BTN_SHOW?.click();
    this.pressedByPad = false;
  }

  /** X switches the list, like the button. */
  triggerControllerXPress() {
    this.BTN_SHOW?.click();
  }

  triggerControllerAPress() {
    this.pressedByPad = true;
    super.triggerControllerAPress();
    this.pressedByPad = false;
    this.noteCheatPress('a');
  }

  /** Left stick moves through the messages. */
  triggerControllerLStickYPress(positive = false) {
    this.padNavigate(positive ? 'down' : 'up');
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'dpad_vertical', this.padFilterControl());
    return glyphs;
  }

  /** Control the d-pad filter steps through, for its button symbol. */
  protected padFilterControl(): GUIControl | undefined {
    return this.BTN_SHOW;
  }

}
