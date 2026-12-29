import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUIButton, GUIControl } from "@engine/gui";
import type { GFFObject } from "@core/resource/GFFObject";
import { cloneGuiControl, findGuiControl, getGuiControlsField, getMaxGuiControlId, setGuiControlId, setGuiControlTag } from "@engine/gui/guiLayoutEdit";
import { TwoDAObject } from "@core/resource/TwoDAObject";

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
  /** A third answer, for the few questions that have one. */
  BTN_OTHER?: GUIButton;

  showCancel: boolean = false;
  showOk: boolean = false;
  messageBoxHeight: number = 0;

  onOk: () => void;
  onCancel: () => void;
  private onOther?: () => void;

  /** What the buttons say by themselves, while they say Yes and No. */
  private usualLabels?: [ok: string, cancel: string];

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

  protected onMenuGFFLoaded(gff: GFFObject): void {
    const cancel = findGuiControl(gff, 'BTN_CANCEL');
    const controls = getGuiControlsField(gff);
    if(!cancel || !controls) return;
    const other = cloneGuiControl(cancel);
    setGuiControlTag(other, 'BTN_OTHER');
    setGuiControlId(other, getMaxGuiControlId(gff) + 1);
    controls.addChildStruct(other);
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    this.BTN_OTHER?.hide();
    this.BTN_OTHER?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onOther?.();
      this.close();
    });
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.defaultExtent.width = this.tGuiPanel.extent.width;
      this.defaultExtent.height = this.tGuiPanel.extent.height;
      this.defaultExtent.top = this.tGuiPanel.extent.top;
      this.defaultExtent.left = this.tGuiPanel.extent.left;

      this.BTN_OK.addEventListener('click', (e) => {
        e.stopPropagation();
        console.log('BTN_OK clicked', this.onOk);
        if(typeof this.onOk === 'function'){
          this.onOk();
        }
        this.close();
      });
      this._button_a = this.BTN_OK;

      this.BTN_CANCEL.addEventListener('click', (e) => {
        e.stopPropagation();
        console.log('BTN_CANCEL clicked', this.onCancel);
        if(typeof this.onCancel === 'function'){
          this.onCancel();
        }
        this.close();
      });
      this._button_b = this.BTN_CANCEL;

      this.tGuiPanel.extent.top = 0;
      this.tGuiPanel.extent.left = 0;
      resolve();
    });
  }

  /** Cancel when the box offers it, otherwise OK. */
  protected getBackControl(): GUIControl | undefined {
    return this.BTN_CANCEL?.isVisible() ? this.BTN_CANCEL : this.BTN_OK;
  }

  show() {
    super.show();
    this.recalculatePosition();
    this.LB_MESSAGE.updateList();
  }

  update(delta: number = 0) {
    super.update(delta);
    if (!this.bVisible)
      return;
  }

  /**
   * Show tutorial.2da row `id` (message / message_pc + nth).
   * Marks PT_TUT_WND_SHOWN bit when opened. Returns true if dialog opened.
   */
  ShowTutorialMessage(id = 0, nth = 0): boolean {
    if(GameState.TutorialManager && !GameState.TutorialManager.isPopupAllowed()){
      return false;
    }
    if(GameState.TutorialWindowTracker?.[id]){
      return false;
    }
    const table = GameState.TwoDAManager?.datatables?.get('tutorial');
    const row = table?.rows?.[id];
    if(!row){
      return false;
    }

    const col = (GameState.GameKey == GameEngineType.KOTOR ? 'message' : 'message_pc') + nth;
    const strRef = TwoDAObject.normalizeValue(row[col], 'number', 0);
    if(strRef <= 0){
      return false;
    }

    this.LB_MESSAGE.extent.top = 0;
    this.LB_MESSAGE.setItem(GameState.TLKManager.GetStringById(strRef).Value);
    const node = this.LB_MESSAGE.children[0];
    this.messageBoxHeight = node.textSize.y;
    this.LB_MESSAGE.extent.height = this.LB_MESSAGE.height = node.textSize.y;
    this.LB_MESSAGE.resizeControl();

    this.showCancel = false;
    this.showOk = true;
    this.resizeModal();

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
    return true;
  }

  showConfirmDialog(strRef = 0, onOk?: () => void, onCancel?: () => void) {
    console.log('showConfirmDialog', strRef);

    if(strRef <= 0){
      return;
    }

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

  /** The same box, for a question that is answered with yes or no. */
  showYesNo(message: string, onYes: () => void, onNo: () => void, other?: { label: string; act: () => void }) {
    this.showConfirmString(message, onYes, onNo);
    this.usualLabels = [this.BTN_OK.text.text, this.BTN_CANCEL.text.text];
    this.BTN_OK.setText('Yes');
    this.BTN_CANCEL.setText('No');
    if(other && this.BTN_OTHER) this.addOther(this.BTN_OTHER, other);
  }

  /** Makes room for a third button, as far below the second as that is below the first. */
  private addOther(button: GUIButton, { label, act }: { label: string; act: () => void }): void {
    const step = this.BTN_CANCEL.extent.top - this.BTN_OK.extent.top;
    const { extent } = this.tGuiPanel;
    this.onOther = act;
    this._button_x = button;
    button.setText(label);
    extent.height = this.height = extent.height + step;
    this.tGuiPanel.recalculate();
    button.extent.top = this.BTN_CANCEL.extent.top + step;
    button.show();
    this.tGuiPanel.resizeControl();
    this.recalculatePosition();
  }

  fromStringRef(strRef: number){
    const tlkString = GameState.TLKManager.GetStringById(strRef);
    if(!tlkString){ return; }
    this.fromString(tlkString.Value);
  }

  fromString(message: string){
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
    this.BTN_OTHER?.hide();
    this.onOther = this._button_x = undefined;
    if(this.usualLabels){
      this.BTN_OK.setText(this.usualLabels[0]);
      this.BTN_CANCEL.setText(this.usualLabels[1]);
      this.usualLabels = undefined;
    }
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
