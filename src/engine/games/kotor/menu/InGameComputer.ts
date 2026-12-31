import { GameState } from "@engine/runtime/GameState";
import { replyNumbersHidden, replyRowText } from "@engine/gui/dialogReplyText";
import { paintReplyRows, replyLookMark } from "@engine/gui/replyRows";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel } from "@engine/gui";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { DLGObject } from "@engine/dialog/DLGObject";
import { DLGNode } from "@engine/dialog/DLGNode";
import { ConversationState } from "@core/enums/dialog/ConversationState";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { AudioEmitter } from "@engine/audio/AudioEmitter";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { AudioEngineChannel } from "@core/enums/audio/AudioEngineChannel";
import { TextureLoader } from "@engine/loaders";
import type { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import type { Creature } from "@engine/module/creature/Creature";
import { isMultiplayerGuest } from "@engine/multiplayer/multiplayerRole";
import { EngineModeController } from '@engine/runtime/EngineModeController';

/**
 * InGameComputer class.
 *
 * — computer terminal dialog UI.
 * The computer's type picks its panel and backdrop in K1 only.
 * UpdateSkills; ambient computer_lp_04 @ ctor.
 *
 * @file InGameComputer.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameComputer extends GameMenu {

  // GameMenu.show applies this.engineMode — must be DIALOG, not GUI default.
  // updateCamera re-shows this every tick; GUI would spam SetEngineMode(0↔3).
  engineMode: EngineMode = EngineMode.DIALOG;

  LBL_STATIC1: GUILabel;
  LBL_STATIC3: GUILabel;
  LBL_STATIC4: GUILabel;
  LBL_STATIC2: GUILabel;
  LBL_REP_UNITS_ICON: GUILabel;
  LBL_COMP_SPIKES_ICON: GUILabel;
  LBL_REP_SKILL_ICON: GUILabel;
  LBL_COMP_SKILL_ICON: GUILabel;
  LBL_REP_UNITS: GUILabel;
  LBL_REP_SKILL: GUILabel;
  LBL_COMP_SPIKES: GUILabel;
  LB_REPLIES: GUIListBox;
  LBL_COMP_SKILL: GUILabel;
  LBL_COMP_SKILL_VAL: GUILabel;
  LBL_COMP_SPIKES_VAL: GUILabel;
  LBL_REP_SKILL_VAL: GUILabel;
  LBL_REP_UNITS_VAL: GUILabel;
  LB_MESSAGE: GUIListBox;
  LBL_OBSCURE: GUILabel;

  owner: GameObject;
  listener: GameObject;

  ended: boolean = false;

  dialog: DLGObject;
  currentEntry: DLGNode;
  startingEntry: DLGNode;

  isListening: boolean;
  state: number = 0;

  conversation_name: string = '';
  /** LB_REPLIES row → index into the replies passed to setReplies. */
  replyIndexMap: number[] = [];
  computerType: number = 0;

  /** looping ambient — volume 0x1e (30). */
  private ambientEmitter: AudioEmitter | undefined;
  private ambientPlaying: boolean = false;

  constructor(){
    super();
    this.gui_resref = 'computer';
    this.background = '1600x1200comp0';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(this.LB_MESSAGE) this.LB_MESSAGE.scrollSound = false;
    if(this.LB_REPLIES) this.LB_REPLIES.hideIdleScrollBar = true;
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      // The line and the replies are written in the layout's own colour.
      const textColor = this.LB_MESSAGE.protoItem?.text.color.clone();
      this.LB_MESSAGE.rowTextColor = textColor;
      this.LB_REPLIES.rowTextColor = textColor;
      this.LBL_COMP_SKILL?.setText(GameState.SWRuleSet?.skills[SkillType.COMPUTER_USE]?.getName() ?? '');
      this.LBL_REP_SKILL?.setText(GameState.SWRuleSet?.skills[SkillType.REPAIR]?.getName() ?? '');
      for(const label of [this.LBL_STATIC1, this.LBL_STATIC2, this.LBL_STATIC3, this.LBL_STATIC4]){
        if(label) label.borderAlpha = 0.4;
      }
      // Pointing at a reply highlights it; one click picks it.
      this.LB_REPLIES.onClicked = (_entry: DLGNode, _control: any, index: number) => {
        if (index < 0) return;
        const replyIndex = this.replyIndexMap[index];
        if (replyIndex === undefined) return;
        GameState.CutsceneManager.selectReplyAtIndex(replyIndex, false);
      }
      resolve();
    });
  }

  /**
   * comptypes.2da names the panel's own art for each type of computer, and the
   * full-screen art behind it goes with it. An unknown type counts as 0.
   */
  setType(computerType: number = 0) {
    this.computerType = computerType & 0xff;
    const table = GameState.TwoDAManager.datatables.get('comptypes');
    if(!table){
      return;
    }
    let rowIndex = this.computerType;
    const rowCount = table.RowCount | 0;
    if(rowCount <= 0){
      return;
    }
    if(rowIndex >= rowCount){
      rowIndex = 0;
    }
    const row = table.getByID(rowIndex) || table.rows[rowIndex];
    if(!row){
      return;
    }
    const bg = String(
      row.ComputerBackground ?? row.computerbackground ?? row.computerBackground ?? ''
    ).trim();
    if(!bg){
      return;
    }
    void this.tGuiPanel?.setFillTextureName(bg, false);
    // The background quad follows `background`; the GUI loads the texture by name.
    this.background = `1600x1200comp${rowIndex}`;
  }

  /**
   * UpdateSkills — Computer Use / Repair ranks and
   * k_computer_spike / k_repair_part stack totals for party leader.
   */
  updateSkills() {
    const leader =
      // A guest leads the party on their own screen; the host's leader is the one at the computer.
      (isMultiplayerGuest() ? GameState.CutsceneManager.listener as Creature : undefined) ||
      GameState.PartyManager?.party?.[0] ||
      GameState.PartyManager.getCurrentPlayer?.();
    const computerRank = leader?.getSkillRank?.(SkillType.COMPUTER_USE) ?? 0;
    const repairRank = leader?.getSkillRank?.(SkillType.REPAIR) ?? 0;

    let spikes = 0;
    let parts = 0;
    const inventory = GameState.InventoryManager?.getInventory?.() || [];
    for(let i = 0; i < inventory.length; i++){
      const item = inventory[i];
      const tag = String(item?.getTag?.() || '').toLowerCase();
      const stack = item?.getStackSize?.() ?? 1;
      if(tag === 'k_computer_spike'){
        spikes += stack;
      }else if(tag === 'k_repair_part'){
        parts += stack;
      }
    }

    this.LBL_COMP_SKILL_VAL?.setText?.(String(computerRank | 0));
    this.LBL_REP_SKILL_VAL?.setText?.(String(repairRank | 0));
    this.LBL_COMP_SPIKES_VAL?.setText?.(String(spikes | 0));
    this.LBL_REP_UNITS_VAL?.setText?.(String(parts | 0));
  }

  private ensureAmbientEmitter() {
    if(this.ambientEmitter){ return this.ambientEmitter; }
    const engine = AudioEngine.GetAudioEngine();
    if(!engine){ return undefined; }
    this.ambientEmitter = new AudioEmitter(engine, AudioEngineChannel.GUI);
    this.ambientEmitter.isLooping = true;
    this.ambientEmitter.setVolume(0x1e);
    void this.ambientEmitter.load();
    return this.ambientEmitter;
  }

  /** computer_lp_04 loop @ volume 0x1e. */
  startAmbient() {
    if(this.ambientPlaying){ return; }
    const emitter = this.ensureAmbientEmitter();
    if(!emitter){ return; }
    this.ambientPlaying = true;
    void emitter.playSound('computer_lp_04');
  }

  stopAmbient() {
    if(!this.ambientPlaying && !this.ambientEmitter){ return; }
    this.ambientPlaying = false;
    this.ambientEmitter?.stop?.(0);
  }

  show(){
    super.show();
    EngineModeController.SetEngineMode(EngineMode.DIALOG);
    this.startAmbient();
  }

  hide(){
    super.hide();
  }

  close(){
    this.stopAmbient();
    super.close();
  }

  /** Text of each reply row (without its number), parallel to replyIndexMap. */
  private replyTexts: string[] = [];
  /** Whether the rows on screen carry numbers. */
  private repliesNumbered = true;
  /** How the rows on screen show the other players' part in a multiplayer choice. */
  private repliesMark = '';

  /** Each row keeps its reply's original number. */
  private replyRows(numbered: boolean): string[] {
    return this.replyTexts.map((text, row) => replyRowText(this.replyIndexMap[row], text, numbered));
  }

  /** Redraw the reply rows when play switches between the pad and keyboard, or another player is choosing. */
  refreshReplyNumbers(){
    const numbered = !replyNumbersHidden();
    const mark = replyLookMark();
    if(numbered === this.repliesNumbered && mark === this.repliesMark) return;
    const list = this.LB_REPLIES;
    if(!list || !this.replyTexts.length || list.children.length !== this.replyTexts.length) return;
    this.repliesNumbered = numbered;
    this.repliesMark = mark;
    const selected = list.selectionIndex;
    list.setItems(this.replyRows(numbered));
    if(selected >= 0) list.setSelectedControl(selected, false);
    paintReplyRows(list, (row) => this.replyIndexMap[row]);
  }

  update(delta: number = 0){
    super.update(delta);
    this.refreshReplyNumbers();
  }

  /**
   * Replies with empty text get no row (SetReplies skips them); the rest keep
   * their original number. A lone empty reply (continue / end) shows no list.
   * `replies` must be the same array as CutsceneManager.currentReplies.
   */
  setReplies(replies: DLGNode[]) {
    this.replyTexts = [];
    this.replyIndexMap = [];
    for(let i = 0; i < replies.length; i++){
      const text = replies[i]?.getCompiledString?.() || '';
      if(!text.length){ continue; }
      this.replyTexts.push(text);
      this.replyIndexMap.push(i);
    }
    this.repliesNumbered = !replyNumbersHidden();
    this.repliesMark = '';
    const texts = this.replyRows(this.repliesNumbered);
    this.LB_REPLIES.setItems(texts);
    if(texts.length){
      this.LB_REPLIES.show();
    }else{
      this.LB_REPLIES.hide();
    }
    // keeps the spoken entry listbox visible under replies.
    this.LB_MESSAGE?.show?.();
    this.updateSkills();
  }

  /**
   * — clear LB_MESSAGE, size the row to
   * GetIdealHeight / font height, AddControls(message label).
   */
  setEntry(entry: DLGNode) {
    this.currentEntry = entry;
    const text = entry?.getCompiledString?.() || '';
    this.LB_MESSAGE.setItem(text || null);
    this.syncMessageItemHeight(text);
    this.LB_MESSAGE.show();
    this.updateSkills();
  }

  /**
   * Match SetDialogMessage height: empty → font height, else wrapped text height.
   * Keeps the PROTOITEM row extent in sync so OrganizeControls places it correctly.
   */
  private syncMessageItemHeight(text: string) {
    const row = this.LB_MESSAGE?.children?.[0];
    if(!row){ return; }
    try{
      if(typeof row.getTextSize === 'function'){
        row.getTextSize();
      }else if(row.text?.geometry?.boundingBox){
        row.text.geometry.computeBoundingBox();
        row.text.geometry.boundingBox.getSize(row.textSize);
      }
      const fontH = (row as any).guiFont?.height || (row as any).guiFont?.getHeight?.() || 14;
      const ideal = (text && text.length)
        ? Math.max(row.extent.height | 0, Math.ceil(row.textSize?.y || 0) | 0)
        : (fontH | 0);
      if(ideal > 0 && (row.extent.height | 0) !== ideal){
        row.extent.height = ideal;
        row.resizeControl?.();
      }
      this.LB_MESSAGE.relayoutAfterRowHeightChange?.();
    }catch(_e){
      // Layout controls may not be fully initialized in tests.
    }
  }

  setDialogMode(state: ConversationState) {
    // : replies listbox toggles visibility; LB_MESSAGE stays at GUI layout
    // (even forces message_label visible when replies show).
    if(state == ConversationState.LISTENING_TO_SPEAKER){
      this.LB_REPLIES?.hide?.();
      this.LB_MESSAGE?.show?.();
    }else{
      if(this.replyIndexMap.length){
        this.LB_REPLIES?.show?.();
      }else{
        this.LB_REPLIES?.hide?.();
      }
      this.LB_MESSAGE?.show?.();
    }
    this.updateSkills();
  }

  /** Up / down choose a reply, A picks it or skips the line, the right stick scrolls the message. */
  triggerControllerAPress() {
    if(GameState.CutsceneManager.isAcceptHeld()) return;
    if(!this.LB_REPLIES?.isVisible()){
      GameState.CutsceneManager.playerSkip();
      return;
    }
    if(this.LB_REPLIES.selectedItem) this.acceptHighlightedReply();
    else if(this.LB_REPLIES.children.length) this.LB_REPLIES.setSelectedControl(0, false);
  }

  triggerControllerStartPress() {
    this.triggerControllerAPress();
  }

  /** Pick the highlighted reply, or the first when none is highlighted. */
  acceptHighlightedReply() {
    const rows = this.LB_REPLIES?.children ?? [];
    const selected = this.LB_REPLIES?.selectedItem;
    const row = selected ? Math.max(0, rows.indexOf(selected)) : 0;
    const replyIndex = this.replyIndexMap[row];
    if(replyIndex === undefined) return;
    GameState.CutsceneManager.selectReplyAtIndex(replyIndex);
  }

  triggerControllerDUpPress() {
    if(this.LB_REPLIES?.isVisible()) this.LB_REPLIES.directionalNavigate('up');
  }

  triggerControllerDDownPress() {
    if(this.LB_REPLIES?.isVisible()) this.LB_REPLIES.directionalNavigate('down');
  }

  triggerControllerDLeftPress() {}

  triggerControllerDRightPress() {}

  triggerControllerRStickYPress(positive = false) {
    if(positive) this.LB_MESSAGE?.scrollDown();
    else this.LB_MESSAGE?.scrollUp();
  }

}
