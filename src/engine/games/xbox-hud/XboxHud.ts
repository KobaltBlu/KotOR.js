import { orderSwitchWeapons } from "@engine/actions/orderSwitchWeapons";
import { GameState } from "@engine/runtime/GameState";
import { Anchor } from "@core/enums/gui/Anchor";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { FeedbackOption } from "@engine/enums/engine/FeedbackOption";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { GameMenu, LBL_MapView, GUIPanelCoordFlags, commitGuiTransform } from "@engine/gui";
import { ResolutionManager } from "@engine/managers/ResolutionManager";
import type { GUIControl, GUIProgressBar } from "@engine/gui";
import { getClientCombatMode } from "@engine/combat/combatEngagement";
import { ActionMenuPanel } from "@engine/menu/ActionMenuPanel";
import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { isTrigger } from "@engine/module/guards/isTrigger";
import { addPartyPortraits, PARTY_PORTRAITS } from "@engine/games/partyPortraits";
import type { GFFObject } from "@core/resource/GFFObject";
import { applyActionIconEnabled, clearActionIcon, getQueuedOrders, partyPortraitFor } from "@engine/games/ingameOverlay";
import { portraitMark } from "@engine/games/portraitArrows";
import {
  type XboxSlotPanel, type XboxTargetKind, chosenFilledSlot, entryMatches, nextFilledSlot, slotActionCount,
  slotSelectedAction, stepSlotAction, weaponSwapStrRef, xboxSlotLayout, placeableUseStrRef, TLK_OPEN,
} from "@engine/games/xbox-hud/xboxHudSlots";

/** The PC in-game overlay the Xbox HUD stands in for. */
interface XboxHudHost {
  tGuiPanel: GUIControl;
  manager: any;
  renderOrderBias: number;
  mobileHud?: { active: boolean };
  _canShowTargetUI(): boolean;
  triggerControllerAPress(): void;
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

/** A slot's frame; the chosen one is drawn yellow, the rest in the dimmer blue. */
const CHOSEN_BORDER = 'lbl_mibox01';
/** "Dialog", offered on a friendly creature. */
const TLK_DIALOG = 371;
/** "No Action", shown with no target. */
const TLK_NO_ACTION = 32236;
const TLK_STEALTH = 325;
const TLK_SELF = 38005;
const TLK_GROUND = 38008;
/** Entry ids for the console-only actions. */
const CONSOLE_DIALOG = 0x3ea;
const CONSOLE_OPEN = 0x3f2;
const CONSOLE_USE_PLACEABLE = 0x3f7;
const CONSOLE_STEALTH = 0x3fd;
const CONSOLE_NO_ACTION = 0x404;
const CONSOLE_SWITCH_WEAPONS = 0x40c;
const SLOT_BORDER = 'lbl_mibox03';
/** The frame art's blue, so the chosen frame can be lifted to pure yellow. */
const FRAME_BLUE = { r: 80 / 255, g: 117 / 255, b: 248 / 255 };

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
  /** Console-only entries ahead of the target actions: Dialog, Open. */
  consolePanel = new ActionMenuPanel();
  /**
   * Console-only entries after the target actions: Stealth, and TSL's
   * weapon-set entry. In the first slot in TSL, the second in KotOR.
   */
  consoleTail = new ActionMenuPanel();
  /** The No Action placeholder, last in the first slot. */
  noActionPanel = new ActionMenuPanel();
  /** Per slot and panel, the part of a PC panel a slot takes. */
  filteredPanels = new Map<string, ActionMenuPanel>();
  targetKind: XboxTargetKind = 0;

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
    this.scaleToViewport = true;
    this.enablePositionScaling = true;
    this.isOverlayGUI = true;
    this.engineMode = EngineMode.INGAME;
    this.panelCoordFlags =
      GUIPanelCoordFlags.UseExtentOffset |
      GUIPanelCoordFlags.DockDesignX |
      GUIPanelCoordFlags.DockDesignY;
  }

  get tsl(): boolean {
    return GameState.GameKey === GameEngineType.TSL;
  }

  get layout(){
    return xboxSlotLayout(GameState.GameKey === GameEngineType.TSL);
  }

  ctl(name: string): GUIControl | undefined {
    return (this as any)[name] instanceof Object ? (this as any)[name] : undefined;
  }

  protected onMenuGFFLoaded(gff: GFFObject): void {
    // The layout keeps a fourth portrait past the right edge; it belongs above the third.
    addPartyPortraits(gff, 3, { x: 0, y: -36 });
  }

  async menuControlInitializer(skipInit: boolean = false){
    await super.menuControlInitializer();
    if(skipInit) return;
    this.tGuiPanel.hideFill();
    this.manager = this.host.manager;
    this.captureTextBox();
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
    for(let n = 1; n <= PARTY_PORTRAITS; n++){
      for(const name of ['LBL_CMBTEFCTRED', 'LBL_CMBTEFCTINC', 'LBL_LEVELUP', 'LBL_LVLUPBG', 'LBL_DEBILATATED', 'LBL_DISABLE', 'LBL_PICKNPC']){
        this.ctl(name + n)?.hide();
      }
    }
    for(let n = 4; n <= PARTY_PORTRAITS; n++) this.togglePartyMember(n, false);
    this.hideTarget();
    this.hideQueue();

    if(this.LBL_MAPVIEW){
      this.miniMap = new LBL_MapView(this.LBL_MAPVIEW);
      this.miniMap.setControl(this.LBL_MAPVIEW);
      this.miniMap.setSize(this.LBL_MAPVIEW.extent.width, this.LBL_MAPVIEW.extent.height);
    }
    this.loaded = true;
  }

  /** The text box's design rects, before it is fitted to its text. */
  textBox?: { box: Rect; text: Rect; bottomTop: number };
  textBoxHeight = -1;

  captureTextBox(){
    const box = this.ctl('LBL_ACTIONDESCBG');
    const text = this.ctl('LBL_ACTIONDESC');
    const bottom = this.ctl('LBL_ACTIONDESCBG2');
    if(!box || !text || !bottom) return;
    const r = (c: GUIControl): Rect => ({ left: c.extent.left, top: c.extent.top, width: c.extent.width, height: c.extent.height });
    this.textBox = { box: r(box), text: r(text), bottomTop: bottom.extent.top };
  }

  /**
   * Fit the text box to its text: it grows up from the action bar, one
   * line high for a short name. The top piece runs a couple of pixels into
   * the bottom one, since at a scaled-up size the rounded edges can leave a
   * gap the scene shows through as a bright line.
   */
  fitTextBox(textHeight: number){
    const tb = this.textBox;
    const box = this.ctl('LBL_ACTIONDESCBG');
    const text = this.ctl('LBL_ACTIONDESC');
    // Matched against the KotOR console; TSL's box keeps its layout size.
    if(!tb || !box || !text || this.tsl) return;
    const PAD = 37, OVERLAP = 2;
    const height = Math.min(tb.bottomTop - tb.box.top, Math.max(textHeight, 17) + PAD);
    if(height === this.textBoxHeight) return;
    this.textBoxHeight = height;
    const top = tb.bottomTop - height;
    this.place(box, { left: tb.box.left, top, width: tb.box.width, height: height + OVERLAP });
    this.place(text, { left: tb.text.left, top: top + 2, width: tb.text.width, height: Math.max(textHeight, 17) + 12 });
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

  /**
   * Scale the 640x480 console layout up as a TV would show it, so the bar,
   * target box and portraits keep their size against the picture; the
   * corners stay docked to the screen edges.
   */
  applyViewportScale(): boolean {
    if(!this.tGuiPanel?.widget) return false;
    const vpW = ResolutionManager.getViewportWidth();
    const vpH = ResolutionManager.getViewportHeight();
    const scale = (vpW > 0 && vpH > 0) ? Math.min(vpH / this.height, vpW / this.width) : 1;
    if(scale === this.scale) return false;
    this.scale = scale;
    this.tGuiPanel.widget.scale.set(scale, scale, 1.0);
    commitGuiTransform(this.tGuiPanel.widget);
    return true;
  }

  /**
   * The slot the bar shows as chosen: the pad's pick, or else the first
   * slot with actions, which is what A uses when nothing has been picked.
   */
  chosenSlot(): number {
    return chosenFilledSlot(this.slotCounts(), GameState.controls?.selectedActionPanelIndex ?? -1);
  }

  show(){
    if(this.applyViewportScale()) this.recalculatePosition();
    this.bVisible = true;
    GameState.scene_gui.add(this.menuGroup);
  }

  /**
   * The chosen slot's frame is drawn yellow. The frame art is blue, so the
   * tint lifts red and green to full and drops blue.
   */
  tintBorder(control: GUIControl | undefined, lit: boolean){
    if(!control) return;
    if((control as any).__xboxLit === lit) return;
    (control as any).__xboxLit = lit;
    if(this.tsl){
      // TSL's frames are dark, and white around the chosen slot.
      if(lit) control.setBorderColor(1, 1, 1);
      else control.setBorderColor(0.4, 0.4, 0.3);
      return;
    }
    if(lit){
      control.setFillColor(1 / FRAME_BLUE.r, 1 / FRAME_BLUE.g, 0);
    }else{
      control.setFillColor(1, 1, 1);
    }
  }

  /** A slot frame's art: K1's box textures; TSL keeps its layout border. */
  setFrame(control: GUIControl | undefined, name: string){
    if(!this.tsl) this.setTexture(control, name);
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

  /** The slot that holds the console tail entries. */
  get tailSlot(): number {
    return this.tsl ? 0 : 1;
  }

  /** A slot's panels in order, with the console entries around them. */
  slotPanels(slot: number): (XboxSlotPanel | undefined)[] {
    const panels = GameState.ActionMenuManager.ActionPanels;
    const list: (XboxSlotPanel | undefined)[] = (this.layout[slot] ?? []).map((ref, i) => {
      const source = (ref.isTarget ? panels.targetPanels : panels.selfPanels)?.[ref.index];
      if(!ref.filter || !source) return source;
      const key = `${slot}:${i}`;
      let part = this.filteredPanels.get(key);
      if(!part){
        part = new ActionMenuPanel();
        this.filteredPanels.set(key, part);
      }
      part.clearActions();
      for(const entry of source.actions) if(entryMatches(entry, ref.filter)) part.addAction(entry);
      return part;
    });
    if(slot === 0) list.unshift(this.consolePanel);
    if(slot === this.tailSlot) list.push(this.consoleTail);
    if(slot === 0) list.push(this.noActionPanel);
    return list;
  }

  /** The PC panel behind `source` in `slot`, or undefined for a console entry. */
  slotRef(slot: number, source: number){
    if(slot === 0){
      if(source === 0) return undefined;
      source -= 1;
    }
    return this.layout[slot]?.[source];
  }

  /**
   * Rebuild the console entries for the current target: Dialog on a
   * friendly creature, Open on a closed door, Stealth (not on hostiles,
   * nor on TSL triggers), TSL's weapon-set entry, and No Action when the
   * first slot has nothing else.
   */
  updateConsoleEntries(){
    const head = this.consolePanel;
    const tail = this.consoleTail;
    const none = this.noActionPanel;
    head.clearActions();
    tail.clearActions();
    none.clearActions();
    const manager = GameState.ActionMenuManager;
    const target = manager.oTarget;
    const kind = this.targetKind;
    const tlk = (id: number) => GameState.TLKManager.GetStringById(id)?.Value || '';
    // Another player has no conversation, only what players can do with each other.
    const isPlayer = !!manager.ActionPanels.targetPanels[0]?.actions[0]?.playerAction;
    if(kind === 3 && isCreature(target) && !target.isDead() && !isPlayer){
      head.addAction({ id: CONSOLE_DIALOG, name: tlk(TLK_DIALOG), icon: 'i_dialog', consoleAction: 'dialog' } as any);
    }
    // KotOR offers Open on any closed door; TSL only when nothing else can
    // be done to it.
    if(isDoor(target) && !target.isOpen() && (!this.tsl || !target.isLocked())){
      head.addAction({ id: CONSOLE_OPEN, name: tlk(TLK_OPEN), icon: 'i_opendoor', consoleAction: 'use' } as any);
    }
    const placeableUse = this.placeableUseEntry(target, tlk);
    if(placeableUse) head.addAction(placeableUse);
    const pc = manager.oPC;
    if(pc && !manager.areaIsRestricted()){
      const stealthKinds = this.tsl ? (kind !== 2 && kind !== 4) : kind !== 4;
      if(stealthKinds && pc.isStealthCapable?.()){
        tail.addAction({
          id: CONSOLE_STEALTH, name: `${tlk(TLK_STEALTH)} (${tlk(TLK_SELF)})`, icon: 'isk_stealth', consoleAction: 'stealth',
        } as any);
      }
      if(this.tsl){
        const e = pc.equipment;
        const swap = weaponSwapStrRef(!!e?.RIGHTHAND, !!e?.LEFTHAND, !!e?.RIGHTHAND2, !!e?.LEFTHAND2);
        if(swap >= 0){
          tail.addAction({ id: CONSOLE_SWITCH_WEAPONS, name: tlk(swap), icon: 'i_swtchwpn', consoleAction: 'switchweapons' } as any);
        }
      }
    }
    if(!target){
      const others = this.slotPanels(0).filter((p) => p !== none);
      if(!slotActionCount(others)){
        none.addAction({ id: CONSOLE_NO_ACTION, name: tlk(TLK_NO_ACTION), icon: 'i_noaction', consoleAction: 'none' } as any);
      }
    }
  }

  /**
   * The console's own way into a usable placeable: Use on a plain one,
   * Open on a container (Search where TSL's appearance says so). TSL
   * leaves Open off a locked container while Bash or Security is on offer.
   */
  placeableUseEntry(target: any, tlk: (id: number) => string){
    if(!isPlaceable(target)) return undefined;
    const panels = GameState.ActionMenuManager.ActionPanels.targetPanels;
    const strRef = placeableUseStrRef({
      usable: target.isUseable(),
      container: !!target.hasInventory,
      locked: !!target.isLocked(),
      tsl: this.tsl,
      otherActions: !!(panels[0]?.actions?.length || panels[1]?.actions?.length),
      useSearch: !!target.getAppearance?.()?.usesearch,
    });
    if(strRef < 0) return undefined;
    return {
      id: CONSOLE_USE_PLACEABLE, name: tlk(strRef), icon: target.hasInventory ? 'i_openplace' : 'i_useplace', consoleAction: 'use',
    } as any;
  }

  /** What the bar is aimed at; see XboxTargetKind. */
  targetKindOf(target: any): XboxTargetKind {
    if(!target) return 0;
    if(isCreature(target)) return GameState.CursorManager.isReticleHostile(target) ? 4 : 3;
    if(isDoor(target)) return 1;
    if(isPlaceable(target)) return target.hasInventory ? 1 : 3;
    if(isTrigger(target)) return 2;
    return 0;
  }

  /**
   * Aiming at a different kind of target puts the chosen slot back to the
   * first, and each slot back to its first panel.
   */
  syncTargetKind(){
    const kind = this.targetKindOf(GameState.ActionMenuManager.oTarget);
    if(kind === this.targetKind) return;
    this.targetKind = kind;
    this.activeSource.fill(0);
    if(GameState.controls) GameState.controls.selectedActionPanelIndex = -1;
  }

  slotCounts(): number[] {
    return this.layout.map((_r, i) => slotActionCount(this.slotPanels(i)));
  }

  /** Move the chosen slot along the bar. Returns the new slot, or -1. */
  cycleSlot(current: number, direction: number): number {
    return nextFilledSlot(this.slotCounts(), current, direction);
  }

  /** Step the chosen slot's action. Returns true when it changed. */
  cycleWithinSlot(slot: number, direction: number): boolean {
    const panels = this.slotPanels(slot);
    if(slotActionCount(panels) <= 1) return false;
    this.activeSource[slot] = stepSlotAction(panels, this.activeSource[slot] ?? 0, direction);
    return true;
  }

  /** Use the chosen slot's action. */
  activateSlot(slot: number){
    const panels = this.slotPanels(slot);
    const picked = slotSelectedAction(panels, this.activeSource[slot] ?? 0);
    if(!picked) return;
    this.activeSource[slot] = picked.source;
    const ref = this.slotRef(slot, picked.source);
    if(!ref){
      switch(picked.action.consoleAction){
        case 'dialog':
        case 'use':
          // Dialog and Open are the target's own default use.
          this.host.triggerControllerAPress();
          break;
        case 'stealth':
          GameState.MenuManager.InGameOverlay?.onStealthToggle?.();
          break;
        case 'switchweapons': {
          const pc = GameState.PartyManager.getCurrentPlayer();
          if(pc) orderSwitchWeapons(pc);
          break;
        }
      }
      return;
    }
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
    const chosen = this.chosenSlot();
    const manager = GameState.ActionMenuManager;
    const pcDead = !!manager.oPC?.isDead?.();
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
        // An empty slot keeps its frame.
        slot.icon?.hide();
        slot.arrow?.hide();
        slot.border?.show();
        this.setFrame(slot.border, SLOT_BORDER);
        this.tintBorder(slot.border, false);
        continue;
      }

      slot.border?.show();
      this.setFrame(slot.border, selected ? CHOSEN_BORDER : SLOT_BORDER);
      this.tintBorder(slot.border, selected);
      if(count > 1) slot.arrow?.show(); else slot.arrow?.hide();

      const picked = slotSelectedAction(panels, this.activeSource[i] ?? 0);
      if(picked){
        this.activeSource[i] = picked.source;
        slot.icon?.show();
        this.setTexture(slot.icon, picked.action.icon);
        const ref = this.slotRef(i, picked.source);
        applyActionIconEnabled(slot.icon as any, picked.action.enabled !== false && !(pcDead && ref));
        const blink = ref && manager.getSlotBlinkOpacity(ref.isTarget, ref.index, picked.action.icon);
        if(blink !== undefined) slot.icon?.setChromeOpacity(blink);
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
    let opacity = 1;
    if(manager.feedbackTimer > 0 && manager.feedbackStrRef >= 0){
      opacity = manager.getFeedbackOpacity();
      text = GameState.TLKManager.GetStringById(manager.feedbackStrRef)?.Value || '';
    }else{
      const chosen = this.chosenSlot();
      if(chosen >= 0){
        const action = slotSelectedAction(this.slotPanels(chosen), this.activeSource[chosen] ?? 0)?.action;
        if(action?.name){
          let name = action.name;
          const ref = this.slotRef(chosen, this.activeSource[chosen] ?? 0);
          // Both consoles list mines as laid on the ground.
          if(ref && !ref.isTarget && ref.index === 3){
            const tlk = (id: number) => GameState.TLKManager.GetStringById(id)?.Value || '';
            name = name.replace(` (${tlk(TLK_SELF)})`, ` (${tlk(TLK_GROUND)})`);
          }
          text = action.stackSize > 1 ? `${name} (${action.stackSize})` : name;
        }
      }
    }
    if(text){
      if(desc.text?.text != text) desc.setText(text);
      if(desc.text?.material) desc.text.material.uniforms.opacity.value = opacity;
      this.fitTextBox(desc.getIdealHeight?.() || 17);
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
    const name = isPlaceable(selected) ? selected.getTargetName() : selected.getName();
    if(this.LBL_NAME && this.LBL_NAME.text.text != name) this.LBL_NAME.setText(name);
    const max = selected.getMaxHP?.() || 0;
    const health = max > 0 ? 100 * Math.min(Math.max(selected.getHP() / max, 0), 1) : 0;
    this.PB_HEALTH?.setProgress(health);
  }

  /** Party slot n (1 leader, the rest the others). */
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
    for(let n = 1; n <= PARTY_PORTRAITS; n++) this.togglePartyMember(n, false);
    for(let i = 0; i < party.length && i < PARTY_PORTRAITS; i++){
      const member = party[i];
      const n = partyPortraitFor(i, party.length);
      this.togglePartyMember(n, true);
      const portrait = this.ctl('LBL_CHAR' + n);
      const resref = member.getPortraitResRef();
      if(portrait && portrait.getFillTextureName() != resref) void portrait.setFillTextureName(resref);
      (this.ctl('PB_VIT' + n) as GUIProgressBar)?.setProgress(Math.min(Math.max(member.getHP() / member.getMaxHP(), 0), 1) * 100);
      (this.ctl('PB_FORCE' + n) as GUIProgressBar)?.setProgress(Math.min(Math.max(member.getFP() / member.getMaxFP(), 0), 1) * 100);
      const levelUp = this.ctl('LBL_LEVELUP' + n);
      const mark = portraitMark(member, !GameState.module?.area?.miniGame);
      if(mark === 'levelup'){
        levelUp?.setPulsingAlpha(true, false, true);
        levelUp?.show();
      }else{
        levelUp?.hide();
      }
      const debilitated = this.ctl('LBL_DEBILATATED' + n);
      if(mark === 'debilitated') debilitated?.show(); else debilitated?.hide();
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
    const orders = getQueuedOrders(pc);
    for(let i = 0; i < 4; i++){
      const label = this.ctl('LBL_QUEUE' + i);
      if(!label) continue;
      label.show();
      const order = orders[i];
      if(order?.icon){
        this.setTexture(label, order.icon);
        label.setChromeOpacity(order.opacity);
      }else{
        label.clearFillTexture();
      }
    }
  }

  updateMiniMap(delta: number){
    const hasMap = !!GameState.module?.area?.areaMap?.available;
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
    this.syncTargetKind();
    this.updateConsoleEntries();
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
