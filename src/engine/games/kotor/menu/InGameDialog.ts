import { GameState } from "@engine/runtime/GameState";
import type { GUISolidQuad } from "@engine/gui/GUIDrawState";
import { GameMenu, commitGuiTransform } from "@engine/gui";
import type { GUIControl, GUIListBox, GUILabel } from "@engine/gui";
import { Anchor } from "@core/enums/gui/Anchor";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { CutsceneMode } from "@core/enums/dialog/CutsceneMode";
import { DLGNode } from "@engine/dialog/DLGNode";
import { ConversationState } from "@core/enums/dialog/ConversationState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { FeedbackOption } from "@engine/enums/engine/FeedbackOption";
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { GUINode } from "@engine/gui/GUINode";
import { replyNumbersHidden, replyRowText } from "@engine/gui/dialogReplyText";
import { paintReplyRows, replyLookMark } from "@engine/gui/replyRows";
import {
  DIALOG_TOP_MARGIN,
  dialogBarHeight,
  dialogPanelRect,
  dialogReplyListHeight,
  dialogTopTextRect,
  type DialogRect,
} from "@engine/gui/dialogLayout";

/**
 * InGameDialog class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file InGameDialog.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** The letterbox bars as plain draw data. */
const LETTERBOX_SOLID: GUISolidQuad = { color: { r: 0, g: 0, b: 0 }, opacity: 1, minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5 };

export class InGameDialog extends GameMenu {

  LBL_MESSAGE: GUILabel;
  LB_REPLIES: GUIListBox;

  //letterbox
  canLetterbox: boolean;
  letterBoxed: boolean;
  topBar: GUINode;
  bottomBar: GUINode;
  /** How far the bars have slid in, 0 to 1. */
  barSlide: number = 0;
  topBarHeight: number = 0;
  bottomBarHeight: number = 0;
  /** The replies are listed, with the line repeated above them. */
  showingReplies: boolean = false;
  /** Reply list height in the layout file. */
  replyListHeight: number = 0;

  // GameMenu.show applies this.engineMode — must be DIALOG, not GUI default
  engineMode: EngineMode = EngineMode.DIALOG;

  constructor(){
    super();
    // Laid out against the screen edges, not a centred 800x600 panel.
    this.scaleToViewport = false;
    this.scaleWithText = true;
    this.gui_resref = 'dialog';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(this.LB_REPLIES) this.LB_REPLIES.hideIdleScrollBar = true;
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.LBL_MESSAGE.setText('');
      this.LBL_MESSAGE.setTextColor(this.LBL_MESSAGE.defaultColor.r, this.LBL_MESSAGE.defaultColor.g, this.LBL_MESSAGE.defaultColor.b);

      this.initializeLayout();
      resolve();
    });
  }

  /** Set up the reply list, the bars and where everything sits (both games). */
  protected initializeLayout(){
    this.replyListHeight = this.LB_REPLIES.extent.height;
    // A reply that wraps takes the lines it needs, whatever the row in the layout is.
    this.LB_REPLIES.forceVariableItemHeight = true;
    this.LB_REPLIES.onClicked = (_entry: DLGNode, _control: any, index: number) => {
      if (index < 0 || GameState.CutsceneManager.isAcceptHeld()) return;
      GameState.CutsceneManager.selectReplyAtIndex(index, false);
    }

    this.topBar = new GUINode();
    this.bottomBar = new GUINode();

    // Renderer-neutral: a solid black unit quad (scaled to the bar).
    this.topBar.userData.guiSolid = this.bottomBar.userData.guiSolid = LETTERBOX_SOLID;

    this.tGuiPanel.widget.add(this.topBar);
    this.tGuiPanel.widget.add(this.bottomBar);
    this.resetLetterBox();
    this.updateTextPosition(true);
  }

  open(){
    this.resetLetterBox();
    super.open();
  }

  show(){
    super.show();
    EngineModeController.SetEngineMode(EngineMode.DIALOG);
  }

  /** Text of each reply row, without its number. */
  private replyTexts: string[] = [];
  /** Whether the rows on screen carry numbers. */
  private repliesNumbered = true;
  /** How the rows on screen show the other players' part in a multiplayer choice. */
  private repliesMark = '';

  setReplies(replies: DLGNode[]) {
    // Indices must match CutsceneManager.currentReplies (continues already removed).
    this.replyTexts = replies.map((r) => r.getCompiledString());
    this.repliesNumbered = !replyNumbersHidden();
    this.repliesMark = '';
    this.LB_REPLIES.setItems(this.replyTexts.map((text, i) => replyRowText(i, text, this.repliesNumbered)));
  }

  /** Redraw the reply rows when play switches between the pad and keyboard, or another player has picked. */
  refreshReplyNumbers(){
    const numbered = !replyNumbersHidden();
    const mark = replyLookMark();
    if(numbered === this.repliesNumbered && mark === this.repliesMark) return;
    const list = this.LB_REPLIES;
    if(!list || !this.replyTexts.length || list.children.length !== this.replyTexts.length) return;
    this.repliesNumbered = numbered;
    this.repliesMark = mark;
    const selected = list.selectionIndex;
    list.setItems(this.replyTexts.map((text, i) => replyRowText(i, text, numbered)));
    if(selected >= 0) list.setSelectedControl(selected, false);
    paintReplyRows(list, (row) => row);
  }

  setDialogMode(state: ConversationState) {
    if(state == ConversationState.LISTENING_TO_SPEAKER){
      // Subtitles off hides only lines the player can follow by ear.
      const showSubtitles = GameState.FeedbackMessageManager.GetFeedbackTypeEnabled(FeedbackOption.Subtitles)
        || !!GameState.CutsceneManager.currentEntry?.isTextForced();
      this.LBL_MESSAGE.setText(showSubtitles ? GameState.CutsceneManager.lastSpokenString : '');
      this.LB_REPLIES.hide();
      this.LB_REPLIES.setItems([]);
      this.updateTextPosition(true);
    }else{
      // The line above the replies shows whether or not subtitles are on.
      this.LBL_MESSAGE.setText(GameState.CutsceneManager.lastSpokenString);
      this.updateTextPosition(false);
      this.LB_REPLIES.show();
      this.LB_REPLIES.updateList();
      this.LB_REPLIES.setSelectedControl(0, false);
    }
  }

  update(delta: number = 0) {
    super.update(delta);
    this.updateLetterBox(delta);
    this.refreshReplyNumbers();
  }

  /** The bars take half a second to slide in; the first line waits for them. */
  updateLetterBox(delta: number = 0){
    if(!this.canLetterbox || this.letterBoxed) return;

    this.barSlide = GameState.CutsceneManager.cutsceneMode == CutsceneMode.ANIMATED
      ? 1
      : Math.min(1, this.barSlide + 2 * Math.min(delta, 0.5));
    this.layoutBars();
    if (this.barSlide < 1) {
      this.LBL_MESSAGE.hide();
    } else {
      this.letterBoxed = true;
      this.LBL_MESSAGE.show();
    }
  }

  /**
   * Put the line where it belongs: at the top of the bottom panel while it is
   * spoken, at the foot of the top bar once the replies are listed. The bars
   * grow to fit it.
   */
  updateTextPosition(isListening: boolean = false) {
    if(!this.topBar) return;
    this.showingReplies = !isListening;
    const width = GameState.ResolutionManager.getViewportWidth();
    const height = GameState.ResolutionManager.getViewportHeight();
    const isTSL = GameState.GameKey == GameEngineType.TSL;
    const vertical = isListening ? GUIControlAlignment.VerticalTop : GUIControlAlignment.VerticalBottom;

    // Wrap the line to its new width first: its height decides the rest.
    this.LBL_MESSAGE.setTextAlignment(GUIControlAlignment.HorizontalCenter | vertical);
    this.LBL_MESSAGE.extent.width = dialogPanelRect(width, height, 0, isTSL).width / this.scale;
    const text = this.LBL_MESSAGE.getText();
    this.LBL_MESSAGE.updateTextGeometry(text);
    const textHeight = text ? this.LBL_MESSAGE.textSize.y * this.scale : 0;

    if (isListening) {
      const panel = dialogPanelRect(width, height, textHeight, isTSL);
      this.placeControl(this.LBL_MESSAGE, panel);
      this.placeReplyList(panel);
      this.bottomBarHeight = height - panel.top;
    } else {
      const topText = dialogTopTextRect(width, height, textHeight);
      this.placeControl(this.LBL_MESSAGE, topText);
      this.topBarHeight = Math.max(0, topText.height + DIALOG_TOP_MARGIN);
    }
    this.LBL_MESSAGE.placeText();
    this.layoutBars();
  }

  /** The replies start at the top of the bottom panel and are as wide as it. */
  private placeReplyList(panel: DialogRect){
    const list = this.LB_REPLIES;
    this.placeControl(list, {
      left: panel.left,
      top: panel.top,
      width: panel.width,
      height: dialogReplyListHeight(this.replyListHeight, (list.protoItem?.guiFont?.height ?? 0) * this.scale),
    });
    // New rows are made, wrapped and measured at the template's width.
    list.protoItem?.control.getFieldByLabel('EXTENT')?.getChildStructs()[0]
      ?.getFieldByLabel('WIDTH')?.setValue(list.getViewportWidth() - list.padding * 2);
    list.calculateBox();
  }

  /** Place a control by screen pixels, whatever size the layout file's panel has. */
  private placeControl(control: GUIControl, rect: DialogRect){
    control.anchor = Anchor.User;
    control.extent.left = rect.left / this.scale;
    control.extent.top = rect.top / this.scale;
    control.extent.width = rect.width / this.scale;
    control.extent.height = rect.height / this.scale;
    control.resizeControl();
    control.calculatePosition();
  }

  private layoutBars(){
    const width = this.viewWidth;
    const height = this.viewHeight;
    const top = Math.trunc(this.topBarHeight * this.barSlide) / this.scale;
    const bottom = Math.trunc(this.bottomBarHeight * this.barSlide) / this.scale;
    this.topBar.visible = top > 0;
    this.bottomBar.visible = bottom > 0;
    this.topBar.scale.set(width, Math.max(1, top), 1);
    this.bottomBar.scale.set(width, Math.max(1, bottom), 1);
    this.topBar.position.y = (height - top) / 2;
    this.bottomBar.position.y = (bottom - height) / 2;
    commitGuiTransform(this.topBar);
    commitGuiTransform(this.bottomBar);
  }

  resize() {
    this.applyViewportScale();
    this.recalculatePosition();
  }

  recalculatePosition() {
    if(!this.topBar) return;
    const width = GameState.ResolutionManager.getViewportWidth();
    const height = GameState.ResolutionManager.getViewportHeight();
    this.topBarHeight = Math.max(0, dialogBarHeight(width, height));
    const showingReplies = this.showingReplies;
    this.updateTextPosition(true);
    if(showingReplies) this.updateTextPosition(false);
    this.LB_REPLIES.updateList();
  }

  /** Take the bars off screen, ready to slide in. */
  resetLetterBox() {
    this.letterBoxed = false;
    this.barSlide = 0;
    this.topBarHeight = Math.max(0, dialogBarHeight(
      GameState.ResolutionManager.getViewportWidth(),
      GameState.ResolutionManager.getViewportHeight()
    ));
    this.layoutBars();
  }

  /** A picks the highlighted reply, or skips the current line while an NPC speaks. */
  triggerControllerAPress() {
    if(!this.LB_REPLIES.isVisible()){
      const cutscene = GameState.CutsceneManager;
      if(cutscene?.active && cutscene.isListening){
        cutscene.playerSkipEntry(cutscene.currentEntry);
      }
      return;
    }
    if (!this.LB_REPLIES.selectedItem || GameState.CutsceneManager.isAcceptHeld()) return;
    GameState.CutsceneManager.selectReplyAtIndex(this.LB_REPLIES.selectionIndex);
  }

  triggerControllerStartPress() {
    this.triggerControllerAPress();
  }

  /** Dialog has no cancel on the pad. */
  triggerControllerBPress() {}

  triggerControllerBackPress() {}

  triggerControllerDUpPress() {
    if(!this.LB_REPLIES.isVisible()) return;
    this.LB_REPLIES.directionalNavigate('up');
  }

  triggerControllerDDownPress() {
    if(!this.LB_REPLIES.isVisible()) return;
    this.LB_REPLIES.directionalNavigate('down');
  }

}
