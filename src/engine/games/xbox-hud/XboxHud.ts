import { GameState } from "@engine/runtime/GameState";
import { Anchor } from "@core/enums/gui/Anchor";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { FeedbackOption } from "@engine/enums/engine/FeedbackOption";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { GameMenu, LBL_MapView, GUIPanelCoordFlags } from "@engine/gui";
import type { GUIControl, GUIProgressBar } from "@engine/gui";
import { getClientCombatMode } from "@engine/combat/combat-engagement";
import { applyActionIconEnabled, clearActionIcon } from "@engine/games/ingame-overlay-utils";
import {
  type XboxSlotPanel, nextFilledSlot, slotActionCount, slotSelectedAction, stepSlotAction, xboxSlotLayout,
} from "@engine/games/xbox-hud/xbox-hud-slots";

/** The PC in-game overlay the Xbox HUD stands in for. */
interface XboxHudHost {
  tGuiPanel: GUIControl;
  manager: any;
  renderOrderBias: number;
  mobileHud?: { active: boolean };
  _canShowTargetUI(): boolean;
  UpdateHUDNotificationIcons(delta: number): void;
}

interface Rect { left: number; top: number; width: number; height: number }

interface SlotControls {
  icon?: GUIControl;
  border?: GUIControl;
  arrow?: GUIControl;
  big: { icon?: Rect; border?: Rect; arrow?: Rect };
  small: { icon?: Rect; border?: Rect; arrow?: Rect };
}

const SELECTED_BORDER = 'lbl_mibox03';
const SLOT_BORDER = 'lbl_mibox01';

/** Whether the pad is driving the game, so the Xbox HUD should show. */
export function xboxHudWanted(): boolean {
  const controls = GameState.controls;
  return !!controls?.controllerHidesCursor && !controls?.touchInputActive;
}

/**
 * XboxHud class.
 *
 * The console games' main interface (KotOR `maininterface`, TSL
 * `maininterface_x`), shown in place of the PC HUD while a controller is in
 * use. One row of action slots sits bottom left: the chosen slot is drawn
 * large, the rest small, with arrows when a slot holds more than one action.
 * The target's name and health sit top left, the party bottom right.
 *
 * @file XboxHud.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class XboxHud extends GameMenu {
  host: XboxHudHost;
  active = false;
  loaded = false;

  miniMap: LBL_MapView;
  slots: SlotControls[] = [];
  /** Per slot, which of its PC panels is showing. */
  activeSource: number[] = [];

  LBL_NAME: GUIControl;
  PB_HEALTH: GUIProgressBar;
  LBL_INDICATE: GUIControl;
  LBL_ACTIONDESC: GUIControl;
  LBL_MAPVIEW: GUIControl;
  LBL_MAPBORDER: GUIControl;
  LBL_QUEUE0: GUIControl;
  LBL_QUEUE1: GUIControl;
  LBL_QUEUE2: GUIControl;
  LBL_QUEUE3: GUIControl;

  constructor(host: XboxHudHost){
    super();
    this.host = host;
    this.gui_resref = GameState.GameKey === GameEngineType.TSL ? 'maininterface_x' : 'maininterface';
    this.background = '';
    this.voidFill = false;
    this.scaleToViewport = false;
    this.enablePositionScaling = true;
    this.isOverlayGUI = true;
    this.userCanClose = false;
    this.engineMode = EngineMode.INGAME;
    this.panelCoordFlags =
      GUIPanelCoordFlags.UseExtentOffset |
      GUIPanelCoordFlags.DockDesignX |
      GUIPanelCoordFlags.DockDesignY;
  }

  get layout(){
    return xboxSlotLayout(GameState.GameKey === GameEngineType.TSL);
  }

  ctl(name: string): GUIControl | undefined {
    return (this as any)[name] instanceof Object ? (this as any)[name] : undefined;
  }

  async menuControlInitializer(skipInit: boolean = false){
    await super.menuControlInitializer();
    if(skipInit) return;
    this.tGuiPanel.hideFill();
    this.manager = this.host.manager;
    this.dockControls();
    this.layerControls();

    const rect = (c?: GUIControl): Rect | undefined =>
      c ? { left: c.extent.left, top: c.extent.top, width: c.extent.width, height: c.extent.height } : undefined;
    this.slots = [];
    for(let i = 0; i < this.layout.length; i++){
      const n = i + 1;
      const slot: SlotControls = {
        icon: this.ctl('LBL_ICON' + n),
        border: this.ctl('LBH_BORDER' + n),
        arrow: this.ctl('LBH_ARROW' + n),
        big: {}, small: {},
      };
      slot.big = { icon: rect(slot.icon), border: rect(slot.border), arrow: rect(slot.arrow) };
      slot.small = {
        icon: rect(this.ctl('LBL_ICON' + n + 'B')) ?? slot.big.icon,
        border: rect(this.ctl('LBH_BORDER' + n + 'B')) ?? slot.big.border,
        arrow: rect(this.ctl('LBH_ARROW' + n + 'B')) ?? slot.big.arrow,
      };
      for(const c of [slot.icon, slot.border, slot.arrow]){
        if(c) c.disableHover = true;
      }
      this.ctl('LBL_ICON' + n + 'B')?.hide();
      this.ctl('LBH_BORDER' + n + 'B')?.hide();
      this.ctl('LBH_ARROW' + n + 'B')?.hide();
      this.slots.push(slot);
      this.activeSource.push(0);
    }

    // Shown only when there is something to say.
    for(const name of [
      'LBL_JOURNAL', 'LBL_CASH', 'LBL_PLOTXP', 'LBL_STEALTHXP', 'LBL_DARKSHIFT', 'LBL_LIGHTSHIFT',
      'LBL_ITEMRCVD', 'LBL_ITEMLOST', 'LBL_SOLOMODE', 'LBL_B', 'LBL_MAP', 'LBL_ARROW',
      'LBL_HIGHLIGHT', 'LBL_ACTIONDESC', 'LBL_ACTIONDESCBG',
    ]){
      this.ctl(name)?.hide();
    }
    for(let n = 1; n <= 4; n++){
      for(const name of ['LBL_CMBTEFCTRED', 'LBL_CMBTEFCTINC', 'LBL_LEVELUP', 'LBL_LVLUPBG', 'LBL_DEBILATATED', 'LBL_DISABLE', 'LBL_PICKNPC']){
        this.ctl(name + n)?.hide();
      }
    }
    // The fourth portrait is laid out past the right edge; the party is three.
    for(const name of ['LBL_CHAR4', 'LBL_BACK4', 'PB_VIT4', 'PB_FORCE4']){
      this.ctl(name)?.hide();
    }
    this.hideTarget();
    this.hideQueue();

    if(this.LBL_MAPVIEW){
      this.miniMap = new LBL_MapView(this.LBL_MAPVIEW);
      this.miniMap.setControl(this.LBL_MAPVIEW);
      this.miniMap.setSize(this.LBL_MAPVIEW.extent.width, this.LBL_MAPVIEW.extent.height);
    }
    this.loaded = true;
  }

  /**
   * Pin each control to the screen corner of its group: the action bar and
   * combat queue bottom left, the target box top left, the map top right and
   * the party bottom right. Left to itself the bar's right end would dock to
   * the centre and split the row on a wide screen.
   */
  dockControls(){
    const midX = this.width / 2;
    const midY = this.height / 2;
    for(const c of this.tGuiPanel.children){
      // The pickup icons along the top keep their centre docking.
      if(/^LBL_(JOURNAL|CASH|PLOTXP|STEALTHXP|DARKSHIFT|LIGHTSHIFT|ITEMRCVD|ITEMLOST)$/.test(c.name)) continue;
      const e = c.extent;
      const top = e.top + e.height / 2 < midY;
      const left = /^LBL_(QUEUE\d|BG1|HIGHLIGHT)$/.test(c.name) || e.left + e.width / 2 < midX;
      c.anchor = top
        ? (left ? Anchor.TopLeft : Anchor.TopRight)
        : (left ? Anchor.BottomLeft : Anchor.BottomRight);
    }
    this.recalculatePosition();
  }

  /**
   * Draw frames and backings before what sits in them, so the portrait
   * shows through its frame and a slot's icon over its box.
   */
  layerControls(){
    const back = /^(LBL_BACK\d|LBL_BG2|LBL_ACTIONDESCBG2?|LBL_INDICATE|LBH_BORDER\d+B?|LBL_LVLUPBG\d)$/;
    const parent = this.tGuiPanel.widget;
    const backing = this.tGuiPanel.children.filter((c) => back.test(c.name)).map((c) => c.widget).filter(Boolean);
    for(let i = backing.length - 1; i >= 0; i--){
      const w = backing[i];
      const at = parent.children.indexOf(w);
      if(at < 0) continue;
      parent.children.splice(at, 1);
      parent.children.unshift(w);
    }
  }

  /** Show or hide to match the input in use. Returns whether it is showing. */
  sync(): boolean {
    const want = this.loaded && xboxHudWanted() && !this.host.mobileHud?.active;
    if(want && !this.active) this.activate();
    else if(!want && this.active) this.deactivate();
    return this.active;
  }

  activate(){
    this.active = true;
    this.host.tGuiPanel.widget.visible = false;
    this.resetSelection();
    if(this.host.tGuiPanel && (this.host as any).bVisible) this.show();
  }

  deactivate(){
    this.active = false;
    this.host.tGuiPanel.widget.visible = true;
    this.resetSelection();
    this.hide();
  }

  resetSelection(){
    if(GameState.controls) GameState.controls.selectedActionPanelIndex = -1;
    GameState.MenuManager?.InGameOverlay?.setActiveControl?.(undefined);
  }

  show(){
    if(this.applyViewportScale()) this.recalculatePosition();
    this.bVisible = true;
    GameState.scene_gui.add(this.menuGroup);
  }

  setTexture(control: GUIControl | undefined, name: string){
    if(control && control.getFillTextureName() != name){
      void control.setFillTextureName(name, true, { transparent: true });
    }
  }

  place(control: GUIControl | undefined, r: Rect | undefined){
    if(!control || !r) return;
    const e = control.extent;
    if(e.left === r.left && e.top === r.top && e.width === r.width && e.height === r.height) return;
    const resized = e.width !== r.width || e.height !== r.height;
    e.left = r.left; e.top = r.top; e.width = r.width; e.height = r.height;
    if(resized) control.resizeControl();
    control.recalculate();
  }

  // -------------------------------------------------------------------------
  // Action slots
  // -------------------------------------------------------------------------

  slotPanels(slot: number): (XboxSlotPanel | undefined)[] {
    const panels = GameState.ActionMenuManager.ActionPanels;
    return (this.layout[slot] ?? []).map((ref) =>
      (ref.isTarget ? panels.targetPanels : panels.selfPanels)?.[ref.index]);
  }

  slotCounts(): number[] {
    return this.layout.map((_r, i) => slotActionCount(this.slotPanels(i)));
  }

  /** Move the chosen slot along the bar. Returns the new slot, or -1. */
  cycleSlot(current: number, direction: number): number {
    return nextFilledSlot(this.slotCounts(), current, direction);
  }

  /** Step the chosen slot's action. */
  cycleWithinSlot(slot: number, direction: number){
    const panels = this.slotPanels(slot);
    if(slotActionCount(panels) <= 1) return;
    this.activeSource[slot] = stepSlotAction(panels, this.activeSource[slot] ?? 0, direction);
  }

  /** Use the chosen slot's action. */
  activateSlot(slot: number){
    const panels = this.slotPanels(slot);
    const picked = slotSelectedAction(panels, this.activeSource[slot] ?? 0);
    if(!picked) return;
    this.activeSource[slot] = picked.source;
    const ref = this.layout[slot][picked.source];
    if(ref.isTarget){
      GameState.ActionMenuManager.onTargetMenuAction(ref.index);
    }else{
      GameState.ActionMenuManager.onSelfMenuAction(ref.index);
    }
  }

  /** Whether `slot` still has actions to choose from. */
  slotFilled(slot: number): boolean {
    return slot >= 0 && slotActionCount(this.slotPanels(slot)) > 0;
  }

  updateSlots(){
    const tsl = GameState.GameKey === GameEngineType.TSL;
    const chosen = GameState.controls?.selectedActionPanelIndex ?? -1;
    const pcDead = !!GameState.ActionMenuManager.oPC?.isDead?.();
    for(let i = 0; i < this.slots.length; i++){
      const slot = this.slots[i];
      const panels = this.slotPanels(i);
      const count = slotActionCount(panels);
      const selected = i === chosen && count > 0;
      const size = selected ? slot.big : slot.small;
      this.place(slot.border, size.border);
      this.place(slot.icon, size.icon);
      this.place(slot.arrow, size.arrow);

      if(!count){
        // KotOR drops an empty slot from the bar; TSL keeps its frame.
        slot.icon?.hide();
        slot.arrow?.hide();
        if(tsl){
          slot.border?.show();
          this.setTexture(slot.border, SLOT_BORDER);
        }else{
          slot.border?.hide();
        }
        continue;
      }

      slot.border?.show();
      this.setTexture(slot.border, selected ? SELECTED_BORDER : SLOT_BORDER);
      if(count > 1) slot.arrow?.show(); else slot.arrow?.hide();

      const picked = slotSelectedAction(panels, this.activeSource[i] ?? 0);
      if(picked){
        this.activeSource[i] = picked.source;
        slot.icon?.show();
        this.setTexture(slot.icon, picked.action.icon);
        applyActionIconEnabled(slot.icon as any, picked.action.enabled !== false && !(pcDead && !this.layout[i][picked.source].isTarget));
      }else{
        clearActionIcon(slot.icon as any);
      }
    }
  }

  /** The text over the bar: feedback first, else the chosen action's name. */
  updateDescription(){
    const desc = this.LBL_ACTIONDESC;
    if(!desc) return;
    const manager = GameState.ActionMenuManager;
    let text = '';
    if(manager.feedbackTimer > 0 && manager.feedbackStrRef >= 0){
      text = GameState.TLKManager.GetStringById(manager.feedbackStrRef)?.Value || '';
    }else{
      const chosen = GameState.controls?.selectedActionPanelIndex ?? -1;
      if(chosen >= 0){
        const action = slotSelectedAction(this.slotPanels(chosen), this.activeSource[chosen] ?? 0)?.action;
        if(action?.name){
          text = action.stackSize > 1 ? `${action.name} (${action.stackSize})` : action.name;
        }
      }
    }
    if(text){
      if(desc.text?.text != text) desc.setText(text);
      desc.show();
      this.ctl('LBL_ACTIONDESCBG')?.show();
    }else{
      desc.hide();
      this.ctl('LBL_ACTIONDESCBG')?.hide();
    }
  }

  // -------------------------------------------------------------------------
  // Target, party, queue, map
  // -------------------------------------------------------------------------

  hideTarget(){
    this.LBL_INDICATE?.hide();
    this.LBL_NAME?.hide();
    this.PB_HEALTH?.hide();
  }

  updateTarget(){
    if(!this.host._canShowTargetUI()){
      this.hideTarget();
      return;
    }
    const selected = GameState.CursorManager.selectedObject;
    this.LBL_INDICATE?.show();
    this.LBL_NAME?.show();
    this.PB_HEALTH?.show();
    const name = selected.getName();
    if(this.LBL_NAME && this.LBL_NAME.text.text != name) this.LBL_NAME.setText(name);
    const max = selected.getMaxHP?.() || 0;
    const health = max > 0 ? 100 * Math.min(Math.max(selected.getHP() / max, 0), 1) : 0;
    this.PB_HEALTH?.setProgress(health);
  }

  /** Party slot n (1 leader, 2 and 3 the others). */
  togglePartyMember(n: number, visible: boolean){
    for(const name of ['LBL_CHAR', 'LBL_BACK', 'PB_FORCE', 'PB_VIT']){
      const c = this.ctl(name + n);
      if(visible) c?.show(); else c?.hide();
    }
    if(!visible){
      this.ctl('LBL_LEVELUP' + n)?.hide();
      this.ctl('LBL_DEBILATATED' + n)?.hide();
    }
  }

  updateParty(){
    const party = GameState.PartyManager.party;
    for(let n = 1; n <= 3; n++) this.togglePartyMember(n, false);
    for(let i = 0; i < party.length && i < 3; i++){
      const member = party[i];
      // Leader, then the second member top right, the third between them.
      const n = i === 0 ? 1 : i === 1 ? 3 : 2;
      this.togglePartyMember(n, true);
      const portrait = this.ctl('LBL_CHAR' + n);
      const resref = member.getPortraitResRef();
      if(portrait && portrait.getFillTextureName() != resref) void portrait.setFillTextureName(resref);
      (this.ctl('PB_VIT' + n) as GUIProgressBar)?.setProgress(Math.min(Math.max(member.getHP() / member.getMaxHP(), 0), 1) * 100);
      (this.ctl('PB_FORCE' + n) as GUIProgressBar)?.setProgress(Math.min(Math.max(member.getFP() / member.getMaxFP(), 0), 1) * 100);
      const levelUp = this.ctl('LBL_LEVELUP' + n);
      if(!GameState.module?.area?.miniGame && member.canLevelUp()){
        levelUp?.setPulsingAlpha(true, false, true);
        levelUp?.show();
      }else{
        levelUp?.hide();
      }
      const debilitated = this.ctl('LBL_DEBILATATED' + n);
      if(member.isDebilitated()) debilitated?.show(); else debilitated?.hide();
    }
  }

  hideQueue(){
    for(const name of ['LBL_BG1', 'LBL_QUEUE0', 'LBL_QUEUE1', 'LBL_QUEUE2', 'LBL_QUEUE3']){
      this.ctl(name)?.hide();
    }
  }

  updateQueue(){
    const pc = GameState.PartyManager.getCurrentPlayer();
    if(!pc || !getClientCombatMode()){
      this.hideQueue();
      return;
    }
    this.ctl('LBL_BG1')?.show();
    const actions = [pc.combatRound.action, ...pc.combatRound.scheduledActionList.slice(0, 3)];
    for(let i = 0; i < 4; i++){
      const label = this.ctl('LBL_QUEUE' + i);
      if(!label) continue;
      label.show();
      const action = actions[i];
      if(action){
        this.setTexture(label, action.iconResRef);
      }else{
        label.clearFillTexture();
      }
    }
  }

  updateMiniMap(delta: number){
    const hasMap = !!GameState.module?.area?.areaMap?.mapResX;
    const show = hasMap &&
      GameState.FeedbackMessageManager.GetFeedbackTypeEnabled(FeedbackOption.MiniMap) &&
      !GameState.module?.area?.miniGame;
    if(show){
      this.LBL_MAPBORDER?.show();
      this.LBL_MAPVIEW?.show();
      this.miniMap?.setVisible(true);
    }else{
      this.LBL_MAPBORDER?.hide();
      this.LBL_MAPVIEW?.hide();
      this.miniMap?.setVisible(false);
    }
    const pc = GameState.PartyManager.getCurrentPlayer();
    if(this.miniMap?.visible && pc){
      this.miniMap.setPosition(pc.position.x, pc.position.y);
      this.miniMap.setRotation(FollowerCamera.facing - Math.PI / 2);
      this.miniMap.render(delta);
    }
  }

  /** Per-frame refresh, run by the in-game overlay in place of its own. */
  updateHud(delta: number){
    if(!this.active) return;
    if(this.renderOrderBias !== this.host.renderOrderBias) this.setRenderOrderBias(this.host.renderOrderBias);
    // A chosen slot that emptied (target lost, last medpac used) lets go.
    const controls = GameState.controls;
    if(controls && controls.selectedActionPanelIndex >= 0 && !this.slotFilled(controls.selectedActionPanelIndex)){
      controls.selectedActionPanelIndex = -1;
    }
    this.updateSlots();
    this.updateDescription();
    this.updateTarget();
    this.updateParty();
    this.updateQueue();
    this.updateMiniMap(delta);
    // The notification icons share names with the PC HUD's.
    this.host.UpdateHUDNotificationIcons.call(this, delta);
    super.update(delta);
  }

  update(_delta: number = 0){
    // Driven by the in-game overlay through updateHud.
  }

  resize(){
    if(this.active && this.applyViewportScale()) this.recalculatePosition();
    else this.recalculatePosition();
  }
}
