import { isMultiplayerGuest, sendOrder, tellPartyPicked } from "@engine/multiplayer/multiplayerRole";
import { isHostsCompanion, isPartyTaken, mostCompanions, NO_COMPANION, setHostsCompanions } from "@engine/multiplayer/hero/companionPick";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu, GUIControl } from "@engine/gui";
import type { GUILabel, GUIButton, GUICheckBox } from "@engine/gui";
import { KEYManager } from "@core/managers/KEYManager";
import { TextureLoader } from "@engine/loaders";
import { Creature } from "@engine/module/creature/Creature";
import { NWScript } from "@engine/nwscript/NWScript";
import { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { guiTextPalette, type GUIRGB } from "@engine/gui/guiTextPalette";

const TLK_REMOVE = 38456;
const TLK_ADD = 38455;
const TLK_LEVEL = 32154;
const TLK_CONFIRM_PARTY = 38328;
const TLK_CONFIRM_PARTY_SINGLE = 38329;
const TLK_DENY_MODIFY = 108426;
const TLK_DENY_UNCONSCIOUS = 126693;
const TLK_DENY_COMBAT = 126692;
const TLK_DENY_SELECT = 42376;
const TLK_DENY_REMOVE = 108425;
const TLK_DENY_FORCED = 42406;
const TLK_MUST_CHOOSE_PARTY = 42405;

const TUTORIAL_PARTY_SELECTION = 41;

/** The colours of the portrait slots and the Add / Remove button. */
export interface PartySelectionColours {
  /** Border and highlight of a portrait picked for the party. */
  selectedBorder: GUIRGB;
  selectedHighlight: GUIRGB;
  /** Border and highlight of a portrait not picked. */
  unselectedBorder: GUIRGB;
  unselectedHighlight: GUIRGB;
  /** Add / Remove when it can be pressed. */
  acceptText: GUIRGB;
  acceptBorder: GUIRGB;
  /** Add when the party is already full or the slot can't change. */
  disabledText: GUIRGB;
  disabledBorder: GUIRGB;
}

const GREEN: GUIRGB = { r: 0, g: 1, b: 0 };
const GREY: GUIRGB = { r: 0.5, g: 0.5, b: 0.5 };
const WHITE: GUIRGB = { r: 1, g: 1, b: 1 };

interface PartySlotState {
  pendingSelected: boolean;
  /** Index in active party when menu opened; -1 if not in party. */
  partyIndex: number;
  forced: boolean;
  /** selectable bit — cleared for forced slots while panel is open. */
  canToggle: boolean;
}

/**
 * MenuPartySelection class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * Picking the party (partyselection): portraits toggle in and out, Done
 * commits the choice, and the focused member's name, level and portrait show.
 *
 * @file MenuPartySelection.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuPartySelection extends GameMenu {

  LBL_CHAR8: GUILabel;
  LBL_CHAR7: GUILabel;
  LBL_CHAR6: GUILabel;
  LBL_CHAR3: GUILabel;
  LBL_CHAR4: GUILabel;
  LBL_CHAR5: GUILabel;
  LBL_CHAR2: GUILabel;
  LBL_CHAR1: GUILabel;
  LBL_CHAR0: GUILabel;
  BTN_NPC0: GUICheckBox;
  BTN_NPC1: GUICheckBox;
  BTN_NPC2: GUICheckBox;
  BTN_NPC3: GUICheckBox;
  BTN_NPC4: GUICheckBox;
  BTN_NPC5: GUICheckBox;
  BTN_NPC6: GUICheckBox;
  BTN_NPC7: GUICheckBox;
  BTN_NPC8: GUICheckBox;

  /** Throwaway creatures built only to show a companion's details. */
  protected previewTemps = new WeakSet<Creature>();
  LBL_NA8: GUILabel;
  LBL_NA5: GUILabel;
  LBL_NA2: GUILabel;
  LBL_NA6: GUILabel;
  LBL_NA3: GUILabel;
  LBL_NA0: GUILabel;
  LBL_NA1: GUILabel;
  LBL_NA4: GUILabel;
  LBL_NA7: GUILabel;
  LBL_3D: GUILabel;
  LBL_TITLE: GUILabel;
  LBL_AVAILABLE: GUILabel;
  LBL_COUNT: GUILabel;
  LBL_BEVEL_M: GUILabel;
  LBL_NPC_NAME: GUILabel;
  LBL_NPC_LEVEL: GUILabel;
  LBL_BEVEL_R: GUILabel;
  LBL_BEVEL_L: GUILabel;
  BTN_DONE: GUIButton;
  BTN_BACK: GUIButton;
  BTN_ACCEPT: GUIButton;

  ignoreUnescapable = false;
  requireAccept = false;
  allowCancel = false;
  forceNPC1 = -1;
  forceNPC2 = -1;

  selectedNPC: number = -1;
  selectedCount = 0;
  canModify = true;
  denyModifyStrRef = TLK_DENY_MODIFY;
  /**
   * TSL opens the screen read-only in an area the party can't leave, and names
   * removals in its refusals. KotOR instead won't open the screen there, and
   * any refusal is the "can't join" message.
   */
  protected readOnlyWhenUnescapable = false;
  /**
   * KotOR hands control to the player's own character when the screen opens,
   * TSL only when accepting takes a companion out of the party.
   */
  protected playerLeadsOnOpen = true;
  scriptName: string;
  onCloseScript: NWScriptInstance;

  slotState: PartySlotState[] = [];

  /** KotOR: green for picked portraits, yellow highlight otherwise, grey when Add is off. */
  protected partyColours(): PartySelectionColours {
    const palette = guiTextPalette();
    return {
      selectedBorder: GREEN,
      selectedHighlight: GREEN,
      unselectedBorder: palette.highlight,
      unselectedHighlight: palette.highlight,
      acceptText: palette.standard,
      acceptBorder: WHITE,
      disabledText: GREY,
      disabledBorder: GREY,
    };
  }

  constructor(){
    super();
    this.gui_resref = 'partyselection';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      for(let i = 0; i < 9; i++){
        this.wireNpcButton(i);
      }

      this.BTN_DONE.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onDone();
      });

      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onBackPressed();
      });

      this.BTN_ACCEPT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onToggleFocused();
      });
      resolve();
    });
  }

  protected wireNpcButton(npcId: number){
    const btn = this.getControlByName('BTN_NPC' + npcId);
    if(!(btn instanceof GUIControl)) return;
    btn.addEventListener('hover', () => this.onHoverNpc(npcId));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onClickNpc(npcId);
    });
  }

  /** Pointing at a portrait shows that member; Add / Remove then acts on them. */
  onHoverNpc(npcId: number){
    if(npcId === this.selectedNPC) return;
    if(!GameState.PartyManager.IsAvailable(npcId)){
      this.onEnterUnavailable();
      return;
    }
    void this.onEnterNPC(npcId);
  }

  /**
   * A click (or pad A) on a portrait focuses it and adds or removes that
   * member at once, as both games do. Add/Remove (BTN_ACCEPT) does the same
   * for the focused portrait.
   */
  onClickNpc(npcId: number){
    if(!GameState.PartyManager.IsAvailable(npcId)){
      this.onEnterUnavailable();
      this.showDenyMessage(
        !this.canModify ? this.denyModifyStrRef :
        this.slotState[npcId]?.forced ? TLK_DENY_FORCED : TLK_DENY_SELECT
      );
      return;
    }
    void this.onEnterNPC(npcId);
    this.onToggleNpc(npcId);
  }

  hide() {
    super.hide();
    setHostsCompanions(undefined);
    this.ignoreUnescapable = false;
    this.requireAccept = false;
    this.allowCancel = false;
  }

  /**
   * Opens the menu.
   * @param scriptName - Exit script resref.
   * @param forceNPC1 - Forced NPC id (-1 none).
   * @param forceNPC2 - Forced NPC id (-1 none).
   * @param allowCancel - K2: allow Back when script-opened.
   * @param requireAccept - script-open flag (Done commit / confirm rules).
   */
  open(scriptName = '', forceNPC1 = -1, forceNPC2 = -1, allowCancel = 0, requireAccept = false) {
    if(!this.canOpen(!!requireAccept)) return;
    if(isMultiplayerGuest() && isPartyTaken()){
      GameState.MenuManager.InGameConfirm?.fromString('The host has filled every place in the party.');
      return;
    }
    this.scriptName = scriptName;
    this.forceNPC1 = forceNPC1;
    this.forceNPC2 = forceNPC2;
    this.allowCancel = !!allowCancel;
    this.requireAccept = !!requireAccept;
    // Script opens always ignore area unescapable (set before show).
    if(this.requireAccept){
      this.ignoreUnescapable = true;
    }
    super.open();
  }

  /** The story waits for this guest to choose, or to go on without a companion. */
  openForGuest(hostsCompanions: number[]){
    setHostsCompanions(hostsCompanions);
    this.open('', -1, -1, 1, true);
  }

  async show() {
    super.show();
    // Before anyone is swapped out, so they come back as they are now.
    if(!isMultiplayerGuest()){
      void GameState.PartyManager.SaveSpawnedMembers().catch((e) => console.error(e));
      if(this.playerLeadsOnOpen) GameState.PartyManager.HandLeadToPlayer();
    }
    const hasForced = this.forceNPC1 > -1 || this.forceNPC2 > -1;
    this.initSlotState(hasForced);
    this.updateCanModify();
    this.updateBackButton();
    this.selectedCount = this.countPendingSelected();
    await this.initPortraits();
    this.updateCount();
    this.updateSelectionHighlight();

    const firstAvailable = this.findFirstAvailableNPC();
    this.selectedNPC = firstAvailable;
    if(firstAvailable > -1){
      await this.onEnterNPC(firstAvailable);
    }else{
      this.onEnterUnavailable();
    }

    TextureLoader.LoadQueue();
    this.onCloseScript = (this.scriptName != '' && this.scriptName != null)
      ? NWScript.Load(this.scriptName)
      : undefined;
    GameState.TutorialManager?.showWindow?.(TUTORIAL_PARTY_SELECTION);
  }

  protected initSlotState(hasForced: boolean){
    const max = GameState.PartyManager.MaxPartyCount;
    this.slotState = [];
    for(let i = 0; i < max; i++){
      const inParty = GameState.PartyManager.IsNPCInParty(i);
      let partyIndex = -1;
      if(inParty){
        partyIndex = GameState.PartyManager.CurrentMembers.findIndex((cm) => cm.memberID == i);
      }
      const forced = (this.forceNPC1 == i || this.forceNPC2 == i);
      this.slotState[i] = {
        pendingSelected: false,
        partyIndex,
        forced,
        canToggle: GameState.PartyManager.IsSelectable(i) && !isHostsCompanion(i),
      };
    }

    if(!hasForced){
      this.selectedCount = GameState.PartyManager.CurrentMembers.length;
      for(let i = 0; i < max; i++){
        if(GameState.PartyManager.IsNPCInParty(i) || isHostsCompanion(i)){
          this.slotState[i].pendingSelected = true;
        }
      }
    }else{
      this.selectedCount = 0;
      for(let i = 0; i < max; i++){
        if(this.slotState[i].forced){
          this.slotState[i].pendingSelected = true;
          this.slotState[i].canToggle = false;
          this.selectedCount++;
        }
      }
    }
  }

  /**
   * The party can't be picked while the player controls a single NPC. A script
   * can always open the screen; otherwise KotOR keeps it shut in an area the
   * party can't leave.
   */
  protected canOpen(requireAccept: boolean): boolean {
    if(!requireAccept && this.readOnlyWhenUnescapable) return true;
    if((GameState.PartyManager.SwitchedPlayerNPC ?? -1) !== -1) return false;
    if(requireAccept) return true;
    return !GameState.module?.area?.unescapable;
  }

  protected updateCanModify(){
    if(!this.readOnlyWhenUnescapable){
      this.canModify = true;
      return;
    }
    // TSL: nor while someone is down or fighting, unless a script opened the screen.
    this.canModify = true;
    this.denyModifyStrRef = TLK_DENY_MODIFY;
    if(this.ignoreUnescapable || this.requireAccept) return;
    if(GameState.module?.area?.unescapable){
      this.canModify = false;
    }else if(!GameState.PartyManager.IsPartyHealthy()){
      this.canModify = false;
      this.denyModifyStrRef = TLK_DENY_UNCONSCIOUS;
    }else if(GameState.PartyManager.IsPartyInCombat()){
      this.canModify = false;
      this.denyModifyStrRef = TLK_DENY_COMBAT;
    }
  }

  /** Greyed when a party has to be picked, but still pressed to be told so. */
  protected updateBackButton(){
    this.BTN_BACK.show();
    this.paintButton(this.BTN_BACK, this.canBack());
  }

  protected findFirstAvailableNPC(): number {
    for(let i = 0; i < GameState.PartyManager.MaxPartyCount; i++){
      if(this.canFocusSlot(i)) return i;
    }
    return -1;
  }

  protected countPendingSelected(): number {
    let n = 0;
    for(let i = 0; i < this.slotState.length; i++){
      if(this.slotState[i]?.pendingSelected) n++;
    }
    return n;
  }

  protected countAvailableSelectable(): number {
    let n = 0;
    for(let i = 0; i < this.slotState.length; i++){
      if(GameState.PartyManager.IsAvailable(i) && this.slotState[i]?.canToggle) n++;
    }
    return n;
  }

  protected countForced(): number {
    let n = 0;
    for(let i = 0; i < this.slotState.length; i++){
      if(this.slotState[i]?.forced) n++;
    }
    return n;
  }

  /** Whether the screen shows this member's slot at all. */
  protected isSlotShown(_npcId: number): boolean {
    return true;
  }

  protected canFocusSlot(npcId: number): boolean {
    return this.isSlotShown(npcId) && GameState.PartyManager.IsAvailable(npcId);
  }

  protected isValidNpc(npcId: number): boolean {
    return npcId >= 0 && npcId < GameState.PartyManager.MaxPartyCount;
  }

  /**
   * Hover / focus an NPC slot — updates name, level, preview, Accept label.
   */
  async onEnterNPC(npcId: number){
    if(!this.isValidNpc(npcId)) return;
    this.selectedNPC = npcId;
    const focusBtn = this.getControlByName('BTN_NPC' + npcId);
    if(focusBtn instanceof GUIControl){
      this.setActiveControl(focusBtn);
    }
    this.updateSelectionHighlight();

    if(!GameState.PartyManager.IsAvailable(npcId)){
      this.onEnterUnavailable();
      return;
    }

    const creature = this.getNPCCreatureForInfo(npcId);
    if(!creature){
      // No template to read: show nothing rather than stale details.
      this.LBL_NPC_NAME.hide();
      this.LBL_NPC_LEVEL.hide();
      this.LBL_3D.hide();
      this.setAddRemoveLabel(true);
      return;
    }

    this.LBL_NPC_NAME.setText(creature.getFullName());
    // "Level", the total level, then the newest class.
    const lastClass = creature.getMainClass();
    const className = lastClass ? lastClass.getName() : '';
    const levelLabel = GameState.TLKManager.GetStringById(TLK_LEVEL)?.Value ?? 'Level';
    this.LBL_NPC_LEVEL.setText(`${levelLabel} ${creature.getTotalClassLevel()} ${className}`.trim());
    this.LBL_NPC_NAME.show();
    this.LBL_NPC_LEVEL.show();

    const slot = this.slotState[npcId];
    this.setAddRemoveLabel(!slot?.pendingSelected);

    await this.updatePreview(npcId, creature);

    // Temp template creatures (not a live companion) must be disposed after use.
    if(this.previewTemps.has(creature)){
      this.previewTemps.delete(creature);
      try { creature.destroy(); }catch(e){}
    }
  }

  /** Nobody to show, and nobody for Add / Remove to act on. */
  protected onEnterUnavailable(){
    this.selectedNPC = -1;
    this.LBL_NPC_NAME.hide();
    this.LBL_NPC_LEVEL.hide();
    this.LBL_3D.hide();
    this.setAddRemoveLabel(true);
    this.clearPreview();
  }

  /**
   * K1: fill LBL_3D with large alignment portrait (baseresref + "3" [+ "e"]).
   * TSL overrides with 3D scene.
   */
  protected async updatePreview(npcId: number, creature: Creature){
    const base = creature.getPortraitResRef() || GameState.PartyManager.GetPortraitByIndex(npcId);
    if(!base){
      this.LBL_3D.hide();
      return;
    }
    let resref = base + '3';
    if(creature.goodEvil < 50){
      const evilRef = resref + 'e';
      if(this.textureExists(evilRef)){
        resref = evilRef;
      }
    }
    if(this.LBL_3D.getFillTextureName() != resref){
      await this.LBL_3D.setFillTextureName(resref);
      // The pointer has moved on to someone else.
      if(this.selectedNPC !== npcId) return;
    }
    this.LBL_3D.show();
  }

  protected clearPreview(){
    // K1 portrait label — nothing to destroy
  }

  protected textureExists(resRef: string): boolean {
    try {
      const key = KEYManager.Key;
      if(!key) return false;
      return !!(
        key.getFileKey(resRef, ResourceTypes['tpc']) ||
        key.getFileKey(resRef, ResourceTypes['tga'])
      );
    }catch(e){
      return false;
    }
  }

  protected getNPCCreatureForInfo(npcId: number): Creature | null {
    const inParty = GameState.PartyManager.GetPartyMemberByNPCId(npcId);
    if(inParty instanceof Creature) return inParty;
    const live = GameState.PartyManager.GetLiveNPCObject(npcId);
    if(live) return live;

    const npc = GameState.PartyManager.NPCS[npcId];
    if(!npc?.template) return null;
    try {
      // Read from a copy without object ids: a creature built from the stored
      // template would take over the ids of the companion and its gear.
      const creature = new Creature(GameState.PartyManager.TemplateWithoutObjectIds(npc.template));
      creature.npcId = npcId;
      creature.initProperties();
      this.previewTemps.add(creature);
      return creature;
    }catch(e){
      return null;
    }
  }

  /**
   * Toggle pending selection for an NPC (BTN_NPC click).
   */
  onToggleNpc(npcId: number){
    if(!this.isValidNpc(npcId)) return;
    this.selectedNPC = npcId;
    this.updateSelectionHighlight();

    if(!this.canModify){
      this.showDenyMessage(this.denyModifyStrRef);
      return;
    }

    const slot = this.slotState[npcId];
    if(!slot) return;

    if(!slot.canToggle){
      if(slot.forced){
        this.showDenyMessage(TLK_DENY_FORCED);
      }else if(isHostsCompanion(npcId)){
        GameState.MenuManager.InGameConfirm?.fromString('That companion is with the host.');
      }else if(!slot.pendingSelected){
        this.showDenyMessage(TLK_DENY_SELECT);
      }else{
        this.showDenyMessage(this.readOnlyWhenUnescapable ? TLK_DENY_REMOVE : TLK_DENY_SELECT);
      }
      return;
    }

    if(!slot.pendingSelected){
      if(this.selectedCount >= mostCompanions()){
        this.setAddRemoveLabel(true);
        this.updateCount();
        return;
      }
      slot.pendingSelected = true;
      this.selectedCount++;
    }else{
      slot.pendingSelected = false;
      this.selectedCount--;
    }

    this.setAddRemoveLabel(!slot.pendingSelected);
    this.updateCount();
    this.updateSelectionHighlight();
  }

  /**
   * BTN_ACCEPT — toggle the currently focused NPC.
   */
  onToggleFocused(){
    if(this.selectedNPC < 0){
      if(!this.canModify) this.showDenyMessage(this.denyModifyStrRef);
      return;
    }
    this.onToggleNpc(this.selectedNPC);
  }

  protected setAddRemoveLabel(showAdd: boolean){
    this.BTN_ACCEPT.setText(GameState.TLKManager.GetStringById(showAdd ? TLK_ADD : TLK_REMOVE).Value);
    // Greyed when the party can't change, or has no room for one more.
    const full = this.selectedCount >= mostCompanions();
    this.paintButton(this.BTN_ACCEPT, this.canModify && !(showAdd && full));
    this.BTN_ACCEPT.show();
  }

  /** A button in its normal or greyed-out colours. */
  protected paintButton(button: GUIButton, enabled: boolean){
    const c = this.partyColours();
    const text = enabled ? c.acceptText : c.disabledText;
    const border = enabled ? c.acceptBorder : c.disabledBorder;
    button.defaultColor?.setRGB(text.r, text.g, text.b);
    if(!button.hover) button.setTextColor(text.r, text.g, text.b);
    button.setBorderColor(border.r, border.g, border.b);
  }

  updateSelectionHighlight() {
    for(let i = 0; i < GameState.PartyManager.MaxPartyCount; i++){
      const btn = this.getControlByName('BTN_NPC' + i);
      if(!(btn instanceof GUIControl)) continue;
      const available = GameState.PartyManager.IsAvailable(i);
      const slot = this.slotState[i];

      if(!this.isSlotShown(i)){
        btn.hide();
        continue;
      }
      btn.show();
      // A click also flips the portrait's own checked state, which draws a
      // blank frame; only the party choice decides the frame here.
      (btn as GUICheckBox).setValue(false);

      if(!available){
        this.frameUnpicked(btn);
        btn.disableHighlight();
        btn.setPulsingAlpha(false);
        continue;
      }

      const colours = this.partyColours();
      if(slot?.pendingSelected){
        btn.showBorder();
        btn.enableBorder();
        btn.setBorderColor(colours.selectedBorder.r, colours.selectedBorder.g, colours.selectedBorder.b);
        btn.setHighlightColor(colours.selectedHighlight.r, colours.selectedHighlight.g, colours.selectedHighlight.b);
      }else{
        this.frameUnpicked(btn);
        btn.setHighlightColor(colours.unselectedHighlight.r, colours.unselectedHighlight.g, colours.unselectedHighlight.b);
      }
      btn.enableHighlight();
      // Only the edges pulse; the portrait stays solid.
      btn.setPulsingAlpha(true, true, false);
    }
  }

  /** KotOR frames only the picked portraits; TSL all of them. */
  protected framesEveryPortrait = false;

  private frameUnpicked(btn: GUIControl){
    const { r, g, b } = this.partyColours().unselectedBorder;
    btn.setBorderColor(r, g, b);
    if(!this.framesEveryPortrait){
      btn.hideBorder();
      return;
    }
    btn.showBorder();
    btn.enableBorder();
    btn.borderAlpha = 1;
  }

  /**
   * K1: numeric remaining slots. TSL overrides with "N Available".
   */
  updateCount() {
    const remaining = mostCompanions() - this.selectedCount;
    this.LBL_COUNT.setText(remaining.toString());
  }

  async initPortraits() {
    for(let i = 0; i < GameState.PartyManager.MaxPartyCount; i++){
      const LBL_CHAR = this.getControlByName('LBL_CHAR' + i);
      const LBL_NA = this.getControlByName('LBL_NA' + i);
      if(!(LBL_CHAR instanceof GUIControl) || !(LBL_NA instanceof GUIControl)) continue;
      LBL_CHAR.hide();
      LBL_NA.hide();
      if(!this.isSlotShown(i)) continue;
      LBL_NA.show();
      if(!GameState.PartyManager.IsAvailable(i)){
        continue;
      }
      LBL_NA.hide();
      const portrait = GameState.PartyManager.GetPortraitByIndex(i);
      if(LBL_CHAR.getFillTextureName() != portrait && !!portrait){
        await LBL_CHAR.setFillTextureName(portrait);
      }
      const selectable = this.slotState[i]?.canToggle && GameState.PartyManager.IsSelectable(i);
      // non-selectable fill alpha 0.25
      LBL_CHAR.setChromeOpacity(selectable ? 1 : 0.25);
      LBL_CHAR.show();
    }
  }

  protected showDenyMessage(strRef: number){
    GameState.MenuManager.InGameConfirm?.fromStringRef(strRef);
  }

  protected onDone(){
    if(!this.requireAccept){
      this.acceptParty(true);
      return;
    }

    const available = this.countAvailableSelectable();
    const forced = this.countForced();
    if(available == 0 || forced == 2){
      this.acceptParty(true);
      return;
    }
    if(available != 0){
      const strRef = (available < 2 || this.selectedCount > 1)
        ? TLK_CONFIRM_PARTY
        : TLK_CONFIRM_PARTY_SINGLE;
      GameState.MenuManager.InGameConfirm.showConfirmDialog(strRef, () => {
        this.acceptParty(true);
      });
    }
  }

  /** Back is offered when no member is forced and no script needs an answer, or the script allows cancelling. */
  protected canBack(): boolean {
    const hasForced = this.forceNPC1 > -1 || this.forceNPC2 > -1;
    return (!hasForced && !this.requireAccept) || this.allowCancel;
  }

  /** A script brings the screen up over the game; in KotOR the player opens it from the map. */
  protected hasMenuSounds(): boolean {
    return this.requireAccept || super.hasMenuSounds();
  }

  protected getBackSound(): string {
    return 'gui_click';
  }

  /** Escape, pad B and pad Back do what the Back button does. */
  protected onCancelKey(){
    this.playBackSound();
    this.onBackPressed();
  }

  /**
   * Leaves the screen when that is allowed. Otherwise the player is told to
   * pick a party and it stays open.
   */
  protected onBackPressed(){
    if(this.canBack()){
      this.onBack();
      return;
    }
    this.showDenyMessage(TLK_MUST_CHOOSE_PARTY);
  }

  protected onBack(){
    if(!this.canBack()) return;

    // The host waits for an answer.
    if(isMultiplayerGuest() && this.requireAccept) sendOrder(makeOrder(OrderKind.PickCompanion, { value: NO_COMPANION }));

    if(this.allowCancel && this.onCloseScript instanceof NWScriptInstance){
      const script = this.onCloseScript;
      this.onCloseScript = undefined;
      this.close();
      // The script reads FALSE: the player cancelled.
      GameState.runScriptVar = 0;
      script.run(undefined, 0);
      return;
    }
    this.close();
  }

  /**
   * Commit the picked members to the live party.
   * @param completed - true when Done (not cancel); sets exit scriptVar for K2.
   */
  async acceptParty(completed: boolean = true){
    const max = GameState.PartyManager.MaxPartyCount;

    if(isMultiplayerGuest()){
      const pick = this.slotState.findIndex((slot, npcId) => slot.pendingSelected && !isHostsCompanion(npcId));
      sendOrder(makeOrder(OrderKind.PickCompanion, { value: pick < 0 ? NO_COMPANION : pick }));
      this.close();
      return;
    }

    // Removals first
    let handedOver = this.playerLeadsOnOpen;
    for(let i = 0; i < max; i++){
      const slot = this.slotState[i];
      if(!slot) continue;
      if(slot.partyIndex != -1 && !slot.pendingSelected){
        if(!handedOver) GameState.PartyManager.HandLeadToPlayer();
        handedOver = true;
        GameState.PartyManager.RemoveNPCById(i);
        slot.partyIndex = -1;
      }
    }

    // Additions
    for(let i = 0; i < max; i++){
      const slot = this.slotState[i];
      if(!slot) continue;
      if(slot.partyIndex == -1 && slot.pendingSelected){
        await GameState.PartyManager.AddNPCById(i);
        slot.partyIndex = GameState.PartyManager.CurrentMembers.findIndex((cm) => cm.memberID == i);
      }
    }

    // Clear forced bits for next open
    for(let i = 0; i < max; i++){
      if(this.slotState[i]) this.slotState[i].forced = false;
    }
    this.forceNPC1 = -1;
    this.forceNPC2 = -1;

    const script = this.onCloseScript;
    const wasRequireAccept = this.requireAccept;
    this.onCloseScript = undefined;
    this.close();

    if(!(script instanceof NWScriptInstance)){
      tellPartyPicked();
      return;
    }
    // A script that opened the screen reads TRUE when the player finished it.
    const scriptVar = (wasRequireAccept && completed) ? 1 : 0;
    const goOn = () => {
      GameState.runScriptVar = scriptVar;
      script.run(undefined, scriptVar);
    };
    if(!tellPartyPicked(goOn)) goOn();
  }

  // --- Legacy helpers kept for subclasses / callers ---

  selectNPC(npcId: number = -1){
    if(!this.isValidNpc(npcId)) return;
    this.selectedNPC = npcId;
    this.onEnterNPC(npcId);
  }

  isNPCRequired(npcId: number = -1){
    if(!this.isValidNpc(npcId)) return false;
    return this.slotState[npcId]?.forced || (this.forceNPC1 == npcId || this.forceNPC2 == npcId);
  }

  canClose() {
    if(this.forceNPC1 > -1 || this.forceNPC2 > -1){
      const force1 = this.forceNPC1 == -1 || this.slotState[this.forceNPC1]?.pendingSelected;
      const force2 = this.forceNPC2 == -1 || this.slotState[this.forceNPC2]?.pendingSelected;
      return !!(force1 && force2);
    }
    return true;
  }

  isAvailable(npcId: number = -1): boolean {
    return GameState.PartyManager.IsAvailable(npcId);
  }

  isSelectable(npcId: number = 0) {
    return GameState.PartyManager.IsSelectable(npcId);
  }

  triggerControllerDUpPress() {
    this.navigateNpcSlot('up');
  }

  triggerControllerDDownPress() {
    this.navigateNpcSlot('down');
  }

  triggerControllerDLeftPress() {
    this.navigateNpcSlot('left');
  }

  triggerControllerDRightPress() {
    this.navigateNpcSlot('right');
  }

  /**
   * Move between the BTN_NPC slots by the GUI file's neighbours, skipping unavailable members.
   */
  protected navigateNpcSlot(direction: 'up' | 'down' | 'left' | 'right'){
    const current = this.getControlByName('BTN_NPC' + this.selectedNPC);
    if(current instanceof GUIControl){
      let next = current.getMoveToControl(direction);
      const seen = new Set<GUIControl>();
      while(next && !seen.has(next)){
        seen.add(next);
        const npcId = this.npcIdFromControl(next);
        if(npcId >= 0 && this.canFocusSlot(npcId)){
          void this.onEnterNPC(npcId);
          return;
        }
        next = next.getMoveToControl(direction);
      }
    }

    // Fallback: walk available slots in a fixed 3-column grid when the GUI file gives no neighbours.
    const max = GameState.PartyManager.MaxPartyCount;
    const cols = 3;
    if(this.selectedNPC < 0){
      const first = this.findFirstAvailableNPC();
      if(first > -1) void this.onEnterNPC(first);
      return;
    }
    if(this.selectedNPC >= max) return;
    const row = Math.floor(this.selectedNPC / cols);
    const col = this.selectedNPC % cols;
    const candidates: number[] = [];
    for(let i = 0; i < max; i++){
      if(i == this.selectedNPC) continue;
      if(!this.canFocusSlot(i)) continue;
      const r = Math.floor(i / cols);
      const c = i % cols;
      if(direction == 'up' && r < row && c == col) candidates.push(i);
      else if(direction == 'down' && r > row && c == col) candidates.push(i);
      else if(direction == 'left' && c < col && r == row) candidates.push(i);
      else if(direction == 'right' && c > col && r == row) candidates.push(i);
    }
    if(!candidates.length){
      for(let step = 1; step < max; step++){
        const delta = (direction == 'left' || direction == 'up') ? -step : step;
        const id = this.selectedNPC + delta;
        if(id >= 0 && id < max && this.canFocusSlot(id)){
          void this.onEnterNPC(id);
          return;
        }
      }
      return;
    }
    candidates.sort((a, b) => {
      if(direction == 'up' || direction == 'left') return b - a;
      return a - b;
    });
    void this.onEnterNPC(candidates[0]);
  }

  protected npcIdFromControl(control: GUIControl): number {
    const name = control?.name || '';
    const match = /^BTN_NPC(\d+)$/i.exec(name);
    if(!match) return -1;
    return parseInt(match[1], 10);
  }

  triggerControllerBPress() {
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerBPress(); return; }
    this.onCancelKey();
  }

  triggerControllerBackPress() {
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerBackPress(); return; }
    this.onCancelKey();
  }

  /** X and Start finish party selection. */
  triggerControllerXPress() {
    if(this.BTN_DONE?.isVisible()) this.BTN_DONE.click();
  }

  triggerControllerStartPress() {
    this.triggerControllerXPress();
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'x', this.BTN_DONE);
    return glyphs;
  }

}
