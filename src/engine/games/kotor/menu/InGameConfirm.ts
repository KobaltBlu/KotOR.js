import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine";
import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { EngineState } from "@engine/enums/engine/EngineState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUIButton, GUIControl } from "@engine/gui";
import { TwoDAObject } from "@core/resource/TwoDAObject";

const TLK_OK = 1580;
const TLK_CONTINUE = 38623;
const TLK_BACK = 38624;

/**
 * InGameConfirm class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file InGameConfirm.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameConfirm extends GameMenu {

  LB_MESSAGE: GUIListBox;
  BTN_OK: GUIButton;
  BTN_CANCEL: GUIButton;

  showCancel: boolean = false;
  showOk: boolean = false;
  messageBoxHeight: number = 0;

  onOk: () => void;
  onCancel: () => void;

  /** The tutorial.2da row on show (-1 for an ordinary message) and its page. */
  private tutorialRow: number = -1;
  private tutorialPage: number = 0;
  /** What the tutorial interrupted. */
  private tutorialPerform?: () => void;
  /** A paged help box (the Pazaak tutorial): its pages, its texts and what closing it does. */
  private help?: { pages: readonly number[], page: number, okText?: number, cancelText?: number, onClose: (accepted: boolean) => void };
  /** The layout's own Cancel text, while a help box shows another. */
  private cancelText?: string;
  /** The tutorial stopped the world, so closing it sets it going again. */
  private tutorialPaused: boolean = false;

  defaultExtent = {
    top: 0,
    left: 0,
    width: 0,
    height: 0,
  }

  constructor(){
    super();
    this.gui_resref = 'confirm';
    this.background = '';
    this.voidFill = false;
    this.isOverlayGUI = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.defaultExtent.width = this.tGuiPanel.extent.width;
      this.defaultExtent.height = this.tGuiPanel.extent.height;
      this.defaultExtent.top = this.tGuiPanel.extent.top;
      this.defaultExtent.left = this.tGuiPanel.extent.left;

      this.BTN_OK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.pressOk();
      });
      this._button_a = this.BTN_OK;

      this.BTN_CANCEL.addEventListener('click', (e) => {
        e.stopPropagation();
        this.pressCancel();
      });
      this._button_b = this.BTN_CANCEL;

      this.tGuiPanel.extent.top = 0;
      this.tGuiPanel.extent.left = 0;
      resolve();
    });
  }

  /** A tutorial turns its page first; what it interrupted runs once the box is gone. */
  protected pressOk(){
    if(this.help){
      if(this.help.page < this.help.pages.length - 1){
        this.showHelpPage(this.help.page + 1);
      }else{
        this.closeHelp(true);
      }
      return;
    }
    if(this.tutorialRow >= 0 && this.showTutorialPage(this.tutorialRow, this.tutorialPage + 1)){
      this.recalculatePosition();
      this.LB_MESSAGE.updateList();
      return;
    }
    const perform = this.tutorialPerform;
    if(typeof this.onOk === 'function'){
      this.onOk();
    }
    this.close();
    perform?.();
  }

  protected pressCancel(){
    if(this.help){
      if(this.help.page > 0){
        this.showHelpPage(this.help.page - 1);
      }else{
        this.closeHelp(false);
      }
      return;
    }
    if(typeof this.onCancel === 'function'){
      this.onCancel();
    }
    this.close();
  }

  /**
   * Show help pages: Continue turns to the next, Back to the one before. Given
   * a cancel text, the first page asks a question instead. `onClose` runs once
   * the box is gone, so it may open the next one.
   */
  showHelp(pages: readonly number[], onClose: (accepted: boolean) => void, okText?: number, cancelText?: number){
    if(!pages.length){ return; }
    this.endTutorial();
    this.help = { pages, page: 0, okText, cancelText, onClose };
    this.onOk = () => {};
    this.onCancel = () => {};
    this.showHelpPage(0);
    this.open();
  }

  private showHelpPage(page: number){
    const help = this.help!;
    help.page = page;
    this.LB_MESSAGE.extent.top = 0;
    this.LB_MESSAGE.setItem(GameState.TLKManager.GetStringById(help.pages[page]).Value);
    this.messageBoxHeight = this.LB_MESSAGE.children[0].textSize.y;
    this.LB_MESSAGE.extent.height = this.LB_MESSAGE.height = this.messageBoxHeight;
    this.LB_MESSAGE.resizeControl();
    this.showOk = true;
    this.showCancel = page > 0 || help.cancelText !== undefined;
    this.cancelText ??= this.BTN_CANCEL?.getText();
    this.setOkText(help.okText ?? TLK_CONTINUE);
    this.BTN_CANCEL?.setText(GameState.TLKManager.GetStringById(page > 0 ? TLK_BACK : help.cancelText ?? TLK_BACK).Value);
    this.resizeModal();
    this.recalculatePosition();
    this.LB_MESSAGE.updateList();
  }

  private closeHelp(accepted: boolean){
    const onClose = this.help!.onClose;
    this.close();
    onClose(accepted);
  }

  private endHelp(){
    if(!this.help) return;
    this.help = undefined;
    this.setOkText(TLK_OK);
    if(this.cancelText !== undefined){
      this.BTN_CANCEL?.setText(this.cancelText);
      this.cancelText = undefined;
    }
  }

  close(){
    super.close();
    this.endTutorial();
    if(this.tutorialPaused){
      this.tutorialPaused = false;
      if(GameState.State === EngineState.PAUSED) GameState.AutoPauseManager.SetPausedByCombat(false);
    }
  }

  private endTutorial(){
    this.endHelp();
    if(this.tutorialRow < 0) return;
    this.tutorialRow = -1;
    this.tutorialPage = 0;
    this.tutorialPerform = undefined;
    this.setOkText(TLK_OK);
  }

  private setOkText(strRef: number){
    this.BTN_OK?.setText(GameState.TLKManager.GetStringById(strRef).Value);
  }

  /** Cancel when the box offers it, otherwise OK. */
  protected getBackControl(): GUIControl | undefined {
    return this.BTN_CANCEL?.isVisible() ? this.BTN_CANCEL : this.BTN_OK;
  }

  /** What had the keyboard when the box opened (a name being typed, say). */
  private focusUnderBox: typeof GameState.MenuManager.activeGUIElement;

  show() {
    super.show();
    this.recalculatePosition();
    this.LB_MESSAGE.updateList();
    if(this.manager.activeGUIElement?.menu !== this){
      this.focusUnderBox = this.manager.activeGUIElement;
    }
    // The box opens on OK, so Enter answers it.
    this.setActiveControl(undefined);
    this.setActiveControl(this.showOk ? this.BTN_OK : this.BTN_CANCEL, false);
  }

  hide() {
    super.hide();
    if(this.manager.activeGUIElement?.menu === this){
      this.manager.activeGUIElement = this.focusUnderBox;
    }
    this.focusUnderBox = undefined;
  }

  update(delta: number = 0) {
    super.update(delta);
    if (!this.bVisible)
      return;
  }

  private tutorialText(id: number, page: number): number {
    const row = GameState.TwoDAManager?.datatables?.get('tutorial')?.rows?.[id];
    if(!row) return 0;
    const col = (GameState.GameKey == GameEngineType.KOTOR ? 'message' : 'message_pc') + page;
    return TwoDAObject.normalizeValue(row[col], 'number', 0);
  }

  /** Lay out one page of a tutorial. False when the row has no such page. */
  private showTutorialPage(id: number, page: number): boolean {
    const strRef = this.tutorialText(id, page);
    if(strRef <= 0) return false;

    this.LB_MESSAGE.extent.top = 0;
    this.LB_MESSAGE.setItem(GameState.TLKManager.GetStringById(strRef).Value);
    const node = this.LB_MESSAGE.children[0];
    this.messageBoxHeight = node.textSize.y;
    this.LB_MESSAGE.extent.height = this.LB_MESSAGE.height = node.textSize.y;
    this.LB_MESSAGE.resizeControl();

    this.showCancel = false;
    this.showOk = true;
    this.resizeModal();

    this.tutorialRow = id;
    this.tutorialPage = page;
    this.setOkText(this.tutorialText(id, page + 1) > 0 ? TLK_CONTINUE : TLK_OK);
    return true;
  }

  /**
   * Show tutorial.2da row `id` (message / message_pc + nth), then its later pages.
   * Marks PT_TUT_WND_SHOWN bit when opened. Returns true if dialog opened.
   * `perform` runs after the last page is closed.
   */
  ShowTutorialMessage(id = 0, nth = 0, perform?: () => void): boolean {
    if(GameState.TutorialManager && !GameState.TutorialManager.isPopupAllowed()){
      return false;
    }
    if(GameState.TutorialWindowTracker?.[id]){
      return false;
    }
    if(!this.showTutorialPage(id, nth)){
      return false;
    }

    this.tutorialPerform = perform;
    this.onOk = () => {};
    this.onCancel = () => {};

    if(GameState.TutorialManager){
      GameState.TutorialManager.markSeen(id);
    }else{
      if(!GameState.TutorialWindowTracker){
        GameState.TutorialWindowTracker = [];
      }
      GameState.TutorialWindowTracker[id] = 1;
    }

    this.open();
    if(GameState.Mode === EngineMode.INGAME && GameState.State === EngineState.RUNNING){
      GameState.AutoPauseManager?.SetPausedByCombat(true, AutoPauseState.Tutorial);
      this.tutorialPaused = true;
    }
    return true;
  }

  showConfirmDialog(strRef = 0, onOk?: () => void, onCancel?: () => void) {
    console.log('showConfirmDialog', strRef);

    if(strRef <= 0){
      return;
    }

    this.endTutorial();
    this.LB_MESSAGE.extent.top = 0;
    this.LB_MESSAGE.setItem(GameState.TLKManager.GetStringById(strRef).Value);
    const node = this.LB_MESSAGE.children[0];
    this.messageBoxHeight = node.textSize.y;
    this.LB_MESSAGE.extent.height = this.LB_MESSAGE.height = node.textSize.y;
    this.LB_MESSAGE.resizeControl();

    this.showCancel = true;//typeof onCancel === 'function';
    this.onCancel = typeof onCancel === 'function' ? onCancel : (() => {});
    this.showOk = typeof onOk === 'function';
    this.onOk = typeof onOk === 'function' ? onOk : (() => {});

    this.resizeModal();
    
    this.open();
  }

  /** OK/Cancel box around already-built text (custom tokens filled in). */
  showConfirmString(message: string, onOk?: () => void, onCancel?: () => void) {
    this.endTutorial();
    this.LB_MESSAGE.extent.top = 0;
    this.LB_MESSAGE.setItem(message);
    const node = this.LB_MESSAGE.children[0];
    this.messageBoxHeight = node.textSize.y;
    this.LB_MESSAGE.extent.height = this.LB_MESSAGE.height = node.textSize.y;
    this.LB_MESSAGE.resizeControl();

    this.showCancel = true;
    this.onCancel = typeof onCancel === 'function' ? onCancel : (() => {});
    this.showOk = true;
    this.onOk = typeof onOk === 'function' ? onOk : (() => {});

    this.resizeModal();
    this.open();
  }

  fromStringRef(strRef: number){
    const tlkString = GameState.TLKManager.GetStringById(strRef);
    if(!tlkString){ return; }
    this.fromString(tlkString.Value);
  }

  fromString(message: string){
    this.endTutorial();
    this.LB_MESSAGE.setItem(message);
    const node = this.LB_MESSAGE.children[0];
    this.messageBoxHeight = node.textSize.y;
    this.LB_MESSAGE.extent.height = this.LB_MESSAGE.height = this.messageBoxHeight;
    this.LB_MESSAGE.resizeControl();
    this.showCancel = false;
    this.showOk = true;
    this.resizeModal();

    this.onOk = () => {};
    this.onCancel = () => {};
    
    this.open();
  }

  resizeModal(){
    this.BTN_CANCEL.hide();
    this.BTN_OK.hide();
    
    let buttonHeight = 0;
    if(this.showCancel){
      buttonHeight += 35;
    }
    if(this.showOk){
      buttonHeight += 35;
    }

    this.tGuiPanel.extent.height = this.height = buttonHeight + this.messageBoxHeight + 30;
    this.tGuiPanel.recalculate();

    this.LB_MESSAGE.extent.top = (-this.tGuiPanel.extent.height) + (this.LB_MESSAGE.extent.height) + buttonHeight + 40;// + (this.LB_MESSAGE.extent.height/2) + 28;
    this.LB_MESSAGE.recalculate();

    if(this.showOk){
      this.BTN_OK.show();
      this.BTN_OK.extent.top = (this.tGuiPanel.extent.height) - (this.BTN_OK.extent.height + 10);
      if(this.showCancel){
        this.BTN_OK.extent.top -= (this.BTN_CANCEL.extent.height + 20);
      }
    }

    if(this.showCancel){
      this.BTN_CANCEL.show();
      this.BTN_CANCEL.extent.top = (this.tGuiPanel.extent.height) - (this.BTN_CANCEL.extent.height + 20);
    }
    this.tGuiPanel.resizeControl();
  }
  
}
