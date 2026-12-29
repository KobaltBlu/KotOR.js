import { isMultiplayer } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine";
import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { EngineState } from "@engine/enums/engine/EngineState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUIButton, GUIControl, GUILabel } from "@engine/gui";
import { createGuiControlStruct, isTslGuiGame } from "@engine/gui/guiControlSchema";
import { cloneGuiControl, findGuiControl, getGuiControlsField, getMaxGuiControlId, setGuiControlId, setGuiControlTag } from "@engine/gui/guiLayoutEdit";
import { GUIControlType } from "@core/enums/gui/GUIControlType";
import type { GFFObject } from "@core/resource/GFFObject";
import { TwoDAObject } from "@core/resource/TwoDAObject";
import type { GUIRGB } from "@engine/gui/guiTextPalette";

const TLK_OK = 1580;
const TLK_CONTINUE = 38623;
const TLK_BACK = 38624;

/** A tutorial's picture, square, above the text. */
const ICON_SIZE = 32;
const ICON_TOP = 10;

/** A box grows this far for a long text, and then the text scrolls. */
const MAX_WIDTH = 440;
const MAX_HEIGHT = 280;
/** Taller than this it widens too, a step at a time. */
const WIDEN_HEIGHT = 160;
const WIDEN_STEP = 40;

const BUTTON_WIDTH = 100;
const BUTTON_WIDTH_STEP = 10;
/** From the text to the first button, and between the buttons. */
const TEXT_GAP = 4;
const BUTTON_GAP = 2;

/** Where a help box goes: above a control with their left edges in line, or beside it on the right. */
export interface HelpBoxPlace {
  control: GUIControl;
  side: 'above' | 'right';
}

/** TSL's names for controller buttons, which it has no pictures of. */
const CONSOLE_BUTTONS = new Set([
  'whitebutton', 'startbutton', 'xbutton', 'ybutton', 'abutton', 'backbutton', 'bbutton',
  'blbutton', 'whbutton', 'uibut_start', 'uibut_x', 'uibut_y',
]);

/** The font of tutorial text; other boxes keep their layout's. */
const TUTORIAL_FONT = 'fnt_d16x16';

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
  LBL_ICON: GUILabel;

  showCancel: boolean = false;
  showOk: boolean = false;
  /** The picture above the text; empty for none. */
  private icon: string = '';
  /** The layout's own sizes, which every box starts from. */
  private layout = { width: 0, height: 0, listTop: 0, listWidth: 0, listHeight: 0, scrollBarWidth: 0 };

  onOk: () => void;
  onCancel: () => void;
  private onOther?: () => void;

  /** What the buttons say by themselves, while they say Yes and No. */
  private usualLabels?: [ok: string, cancel: string];

  /** The tutorial.2da row on show (-1 for an ordinary message) and its page. */
  private tutorialRow: number = -1;
  private tutorialPage: number = 0;
  /** What the tutorial interrupted. */
  private tutorialPerform?: () => void;
  /** A paged help box (the Pazaak tutorial): its pages, its texts and what closing it does. */
  private help?: { pages: readonly number[], page: number, okText?: number, cancelText?: number, place?: HelpBoxPlace, onClose: (accepted: boolean) => void };
  /** The layout's own Cancel text, while a help box shows another. */
  private cancelText?: string;
  /** The layout's font, while a tutorial has its own up. */
  private messageFont?: string;
  /** The button has a text of its own. */
  private ownOkText = false;
  /** The box stopped the world for this reason, so closing it sets it going again. */
  private pausedFor?: AutoPauseState;
  /** A script's message box: closing it ends whatever pause is on, the player's own too. */
  private endsAnyPause = false;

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
    getGuiControlsField(gff)?.addChildStruct(createGuiControlStruct({
      type: GUIControlType.Label,
      tag: 'LBL_ICON',
      id: getMaxGuiControlId(gff) + 1,
      parentTag: gff.RootNode.getFieldByLabel('TAG')?.getValue(),
      left: 0, top: ICON_TOP, width: ICON_SIZE, height: ICON_SIZE,
      includeInnerOffsetY: isTslGuiGame(GameState.GameKey),
    }));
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
    this.layout = {
      width: this.tGuiPanel.extent.width,
      height: this.tGuiPanel.extent.height,
      listTop: this.LB_MESSAGE.extent.top,
      listWidth: this.LB_MESSAGE.extent.width,
      listHeight: this.LB_MESSAGE.extent.height,
      scrollBarWidth: this.LB_MESSAGE.scrollbar?.extent.width ?? 0,
    };
    this.LBL_ICON?.setFillColor(1, 1, 1);
    this.LBL_ICON?.hide();
    if(this.LB_MESSAGE) this.LB_MESSAGE.hideIdleScrollBar = true;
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

  /** Give the next box the colours of the screen it opens over. Only TSL's boxes change colour. */
  setMessageColors(_border: GUIRGB){}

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
   * the box is gone, so it may open the next one. With a `place` the box sits
   * beside that control rather than in the middle of the screen.
   */
  showHelp(pages: readonly number[], onClose: (accepted: boolean) => void, okText?: number, cancelText?: number, place?: HelpBoxPlace){
    if(!pages.length){ return; }
    this.endTutorial();
    this.help = { pages, page: 0, okText, cancelText, place, onClose };
    this.onOk = () => {};
    this.onCancel = () => {};
    this.showHelpPage(0);
    this.open();
  }

  private showHelpPage(page: number){
    const help = this.help!;
    help.page = page;
    const message = GameState.TLKManager.GetStringById(help.pages[page]).Value;
    this.LB_MESSAGE.setItem(message);
    this.showOk = true;
    this.showCancel = page > 0 || help.cancelText !== undefined;
    this.cancelText ??= this.BTN_CANCEL?.getText();
    this.setOkText(help.okText ?? TLK_CONTINUE);
    this.BTN_CANCEL?.setText(GameState.TLKManager.GetStringById(page > 0 ? TLK_BACK : help.cancelText ?? TLK_BACK).Value);
    this.resizeModal(message);
    if(help.place) this.placeBeside(help.place);
    this.recalculatePosition();
    this.LB_MESSAGE.updateList();
  }

  /** The panel's place is measured from the middle of the screen; the box stays on the screen. */
  private placeBeside({ control, side }: HelpBoxPlace){
    const { menu, extent } = control;
    const ratio = (menu.scale || 1) / (this.scale || 1);
    const box = this.tGuiPanel.extent;
    const left = (extent.left - menu.width / 2) * ratio;
    const top = (extent.top - menu.height / 2) * ratio;
    const x = side === 'right' ? left + extent.width * ratio : left;
    const y = side === 'right' ? top + (extent.height * ratio - box.height) / 2 : top - box.height;
    const within = (at: number, size: number, room: number) =>
      Math.trunc(Math.max(-room / 2, Math.min(at, room / 2 - size)) + size / 2);
    box.left = within(x, box.width, this.viewWidth);
    box.top = within(y, box.height, this.viewHeight);
  }

  private closeHelp(accepted: boolean){
    const onClose = this.help!.onClose;
    this.close();
    onClose(accepted);
  }

  private endHelp(){
    if(!this.help) return;
    if(this.help.place){
      this.tGuiPanel.extent.left = 0;
      this.tGuiPanel.extent.top = 0;
      this.recalculatePosition();
    }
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
    this.resumeWorld();
  }

  /** Hold the world still behind the box. A game already paused, in a conversation or shared with others is left as it is. */
  private holdWorld(reason: AutoPauseState){
    if(isMultiplayer() || GameState.Mode !== EngineMode.INGAME || GameState.State !== EngineState.RUNNING) return;
    GameState.AutoPauseManager?.SetPausedByCombat(true, reason);
    this.pausedFor = reason;
  }

  /** End the box's own pause and no other, unless it ends any. */
  private resumeWorld(){
    const reason = this.pausedFor;
    const endsAny = this.endsAnyPause;
    this.pausedFor = undefined;
    this.endsAnyPause = false;
    if(GameState.State !== EngineState.PAUSED) return;
    if(endsAny || (reason !== undefined && GameState.AutoPauseManager.CurrentReason === reason)){
      GameState.AutoPauseManager.SetPausedByCombat(false);
    }
  }

  private endTutorial(){
    this.endQuestion();
    this.endHelp();
    this.endNotice();
    if(this.messageFont !== undefined){
      this.LB_MESSAGE.setRowFont(this.messageFont);
      this.messageFont = undefined;
    }
    this.icon = '';
    if(this.tutorialRow < 0) return;
    this.tutorialRow = -1;
    this.tutorialPage = 0;
    this.tutorialPerform = undefined;
    this.setOkText(TLK_OK);
  }

  /** The button of a box that named its own says OK again. */
  private endNotice(){
    if(!this.ownOkText) return;
    this.ownOkText = false;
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

    this.messageFont ??= this.LB_MESSAGE.setRowFont?.(TUTORIAL_FONT);
    const message = GameState.TLKManager.GetStringById(strRef).Value;
    this.LB_MESSAGE.setItem(message);

    this.showCancel = false;
    this.showOk = true;
    this.tutorialRow = id;
    this.tutorialPage = page;
    this.icon = this.tutorialIcon(id);
    this.setOkText(this.tutorialText(id, page + 1) > 0 ? TLK_CONTINUE : TLK_OK);
    this.resizeModal(message);
    return true;
  }

  private tutorialIcon(id: number): string {
    const icon = String(GameState.TwoDAManager?.datatables?.get('tutorial')?.rows?.[id]?.icon ?? '');
    if(icon.startsWith('*')) return '';
    if(GameState.GameKey == GameEngineType.TSL && CONSOLE_BUTTONS.has(icon.toLowerCase())) return '';
    return icon;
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
    this.holdWorld(AutoPauseState.Tutorial);
    return true;
  }

  showConfirmDialog(strRef = 0, onOk?: () => void, onCancel?: () => void) {
    console.log('showConfirmDialog', strRef);

    if(strRef <= 0){
      return;
    }

    this.endTutorial();
    const message = GameState.TLKManager.GetStringById(strRef).Value;
    this.LB_MESSAGE.setItem(message);

    this.showCancel = true;//typeof onCancel === 'function';
    this.onCancel = typeof onCancel === 'function' ? onCancel : (() => {});
    this.showOk = typeof onOk === 'function';
    this.onOk = typeof onOk === 'function' ? onOk : (() => {});

    this.resizeModal(message);
    
    this.open();
  }

  /** OK/Cancel box around already-built text (custom tokens filled in). */
  showConfirmString(message: string, onOk?: () => void, onCancel?: () => void) {
    this.endTutorial();
    this.LB_MESSAGE.setItem(message);

    this.showCancel = true;
    this.onCancel = typeof onCancel === 'function' ? onCancel : (() => {});
    this.showOk = true;
    this.onOk = typeof onOk === 'function' ? onOk : (() => {});

    this.resizeModal(message);
    this.open();
  }

  /** The same box, for a question that is answered with yes or no. */
  showYesNo(message: string, onYes: () => void, onNo: () => void, other?: { label: string; act: () => void }) {
    this.showConfirmString(message, onYes, onNo);
    this.usualLabels = [this.BTN_OK.text.text, this.BTN_CANCEL.text.text];
    this.BTN_OK.setText('Yes');
    this.BTN_CANCEL.setText('No');
    if(other && this.BTN_OTHER){
      this.BTN_OTHER.setText(other.label);
      this.onOther = other.act;
      this._button_x = this.BTN_OTHER;
    }
    this.resizeModal(message);
  }

  /** The buttons say what they usually do again, and there are only two. */
  private endQuestion(): void {
    this.onOther = this._button_x = undefined;
    if(!this.usualLabels) return;
    this.BTN_OK.setText(this.usualLabels[0]);
    this.BTN_CANCEL.setText(this.usualLabels[1]);
    this.usualLabels = undefined;
  }

  /** A box with one button, which says OK unless given its own text, and a picture above the text if given one. */
  fromStringRef(strRef: number, okText?: number, icon: string = ''){
    const tlkString = GameState.TLKManager.GetStringById(strRef);
    if(!tlkString){ return; }
    this.fromString(tlkString.Value, okText, icon);
  }

  /** A script's box: the world waits until it is closed. */
  showScriptMessage(strRef: number, icon: string = ''){
    if(!GameState.TLKManager.GetStringById(strRef)) return;
    this.fromStringRef(strRef, undefined, icon);
    this.holdWorld(AutoPauseState.ScriptMessage);
    this.endsAnyPause = !isMultiplayer();
  }

  fromString(message: string, okText?: number, icon: string = ''){
    this.endTutorial();
    this.icon = icon;
    if(okText !== undefined){
      this.setOkText(okText);
      this.ownOkText = true;
    }
    this.LB_MESSAGE.setItem(message);
    this.showCancel = false;
    this.showOk = true;
    this.resizeModal(message);

    this.onOk = () => {};
    this.onCancel = () => {};
    
    this.open();
  }

  /** Fit the box to its text and buttons, then place them down its middle. */
  resizeModal(message: string){
    const { layout } = this;
    const list = this.LB_MESSAGE;
    const other = this.onOther ? this.BTN_OTHER : undefined;
    const buttons = [this.showOk ? this.BTN_OK : undefined, this.showCancel ? this.BTN_CANCEL : undefined, other]
      .filter((button) => !!button);

    let height = layout.height;
    let listTop = layout.listTop;
    if(this.icon){
      height += ICON_SIZE;
      listTop += ICON_SIZE;
    }
    if(!this.showCancel) height -= this.BTN_CANCEL.extent.height + BUTTON_GAP;
    if(!this.showOk) height -= this.BTN_OK.extent.height;
    if(other) height += other.extent.height + BUTTON_GAP;

    const buttonWidth = Math.max(0, ...buttons.map((button) => this.fitButton(button)));
    if(GameState.GameKey == GameEngineType.TSL){
      for(const button of buttons) button.setExtentWidth(buttonWidth);
    }
    let width = Math.max(layout.width, buttonWidth - 2);
    let listWidth = layout.listWidth + (width - layout.width);
    let listHeight = layout.listHeight;

    // The scroll bar takes no room from a text that fits.
    if(list.scrollbar) list.scrollbar.extent.width = 0;
    const wrap = () => {
      list.setExtentWidth(listWidth);
      list.resizeControl();
      list.setItem(message);
      return list.children[0].textSize.y;
    };
    let textHeight = wrap();
    const spare = list.extent.height - list.getViewportInnerHeight() + list.padding;
    const fits = () => textHeight + spare <= listHeight;
    const lineHeight = Math.max(1, list.children[0].guiFont?.height ?? list.getFontHeight());
    while(!fits() && (width < MAX_WIDTH || height < MAX_HEIGHT)){
      if(height > WIDEN_HEIGHT && width < MAX_WIDTH){
        width += WIDEN_STEP;
        listWidth += WIDEN_STEP;
        textHeight = wrap();
        if(fits()) break;
      }
      if(height < MAX_HEIGHT){
        height += lineHeight;
        listHeight += lineHeight;
      }
    }
    list.setExtentTop(listTop);
    list.setExtentHeight(listHeight);
    if(!fits()){
      if(list.scrollbar) list.scrollbar.extent.width = layout.scrollBarWidth;
      wrap();
    }else{
      list.resizeControl();
    }

    this.width = width;
    this.height = height;
    this.tGuiPanel.extent.width = width;
    this.tGuiPanel.extent.height = height;
    this.tGuiPanel.resizeControl();

    this.BTN_OK.hide();
    this.BTN_CANCEL.hide();
    this.BTN_OTHER?.hide();
    let top = listTop + listHeight + TEXT_GAP;
    for(const button of buttons){
      button.setExtentLeft(Math.trunc((width - button.extent.width) / 2));
      button.setExtentTop(top);
      button.resizeControl();
      button.buildText();
      button.show();
      top += button.extent.height + BUTTON_GAP;
    }

    if(this.icon){
      this.LBL_ICON?.setExtentLeft(Math.trunc((width - ICON_SIZE) / 2));
      void this.LBL_ICON?.setFillTextureName(this.icon, false, { transparent: true });
      this.LBL_ICON?.show();
    }else{
      this.LBL_ICON?.hide();
    }
    this.tGuiPanel.recalculate();
  }

  /** Widen a button until its text goes on one line. */
  private fitButton(button: GUIButton): number {
    const frame = 2 * (button.border.inneroffset || 0);
    const textWidth = button.guiFont?.getWordWidth(button.getText()) ?? 0;
    let width = BUTTON_WIDTH;
    while(width < textWidth) width += BUTTON_WIDTH_STEP;
    button.setExtentWidth(width + frame);
    return width + frame;
  }
  
}
