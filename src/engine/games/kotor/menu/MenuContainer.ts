import { isContainerInUse, isMultiplayer, isMultiplayerGuest, sendOrder } from "@engine/multiplayer/multiplayerRole";
import { takeFrom } from "@engine/multiplayer/orders/takeFrom";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import { InventoryDisturbType } from "@core/enums/nwscript/InventoryDisturbType";
import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { EngineState } from "@engine/enums/engine/EngineState";
import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameMenu, GUILabel, GUIListBox, GUIButton } from "@engine/gui";
import type { Item } from "@engine/module/Item";
import { notifyModuleItemLost } from "@engine/actions/itemTransfer";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { MenuContainerMode } from "@core/enums/gui/MenuContainerMode";
import { GUIInventoryItem } from "@engine/gui/proto-item/GUIInventoryItem";
import { Mouse } from "@engine/controls/Mouse";

/** TLK: "Items Available to Place in Container" */
const STR_ITEMS_AVAILABLE = 392;
/** TLK: "Container Inventory" */
const STR_CONTAINER_INVENTORY = 393;
/** TLK: "Container is Empty" */
const STR_CONTAINER_EMPTY = 394;
/** TLK K2: "Target's Inventory is empty" */
const STR_TARGET_INVENTORY_EMPTY = 119906;
/** TLK: "Switch To" */
const STR_SWITCH_TO = 47884;
/** TLK: "Get Items" */
const STR_GET_ITEMS = 38542;
/** Only with other players can things be taken one at a time. */
const TAKE_HINT = 'Double-click takes one item, Get Items takes all.';
/** TLK: K1 "Give Item" / K2 "Give Items" */
const STR_GIVE_ITEMS = 38543;

/**
 * MenuContainer class.
 *
 * — take-all from container inventory, or give
 * non-plot items into the container (click item / OK in give mode).
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuContainer.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuContainer extends GameMenu {

  engineMode: EngineMode = EngineMode.INGAME;
  LBL_MESSAGE: GUILabel;
  /** Present on K2 container_p; mirrors BTN_OK caption. */
  LBL_OK: GUILabel;
  LB_ITEMS: GUIListBox;
  BTN_OK: GUIButton;
  BTN_GIVEITEMS: GUIButton;
  BTN_CANCEL: GUIButton;
  container: GameObject;
  mode: MenuContainerMode = MenuContainerMode.TAKE_ITEMS;
  selectedItem: Item;
  /** Whether there was anything inside when the screen opened. */
  protected openedWithItems = false;
  private pausedWorld = false;

  constructor(){
    super();
    this.gui_resref = 'container';
    this.background = '';
    this.voidFill = false;
    this.isOverlayGUI = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {

      this.BTN_CANCEL.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_CANCEL;

      this.BTN_OK.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.mode == MenuContainerMode.TAKE_ITEMS){
          this.takeAllItems();
        }else{
          this.giveItem(this.selectedItem);
        }
      });
      this._button_a = this.BTN_OK;

      this.BTN_GIVEITEMS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onSwitchMode();
      });
      this._button_x = this.BTN_GIVEITEMS;

      this.LB_ITEMS.onSelected = (item: Item) => {
        this.selectedItem = item;
      };

      // A double click on an item puts it in the container.
      this.LB_ITEMS.onActivated = (item: Item) => {
        this.selectedItem = item;
        if(this.mode == MenuContainerMode.GIVE_ITEMS){
          this.giveItem(item);
        }else if(isMultiplayer()){
          this.takeItem(item);
        }
      };

      // K1 container.gui parks the dialog at design-canvas (164,68) ≈ centered on
      // 640×480. KotOR.js centers by panel size at widget (0,0); keep that visual
      // and zero the GFF origin so GetLocalMouseCoords / hit tests match (same
      // pattern as InGameConfirm). Leaving LEFT/TOP=164/68 made hitboxes drift.
      this.tGuiPanel.extent.left = 0;
      this.tGuiPanel.extent.top = 0;

      resolve();
    });
  }

  protected onSwitchMode(): void {
    this.setMode(this.mode == MenuContainerMode.TAKE_ITEMS ? MenuContainerMode.GIVE_ITEMS : MenuContainerMode.TAKE_ITEMS);
  }

  hide() {
    super.hide();
  }

  AttachContainer(object: GameObject){
    this.container = object;
  }

  open() {
    super.open();
    this.stopWorld();
  }

  close() {
    super.close();
    this.resumeWorld();
    this.closeContainerObject();
  }

  /** The world waits while a container is open, unless others are playing in it. */
  protected stopWorld() {
    if(isMultiplayer() || GameState.State !== EngineState.RUNNING) return;
    GameState.AutoPauseManager.SetPausedByCombat(true, AutoPauseState.Container);
    this.pausedWorld = true;
  }

  protected resumeWorld() {
    if(!this.pausedWorld) return;
    this.pausedWorld = false;
    if(GameState.State === EngineState.PAUSED) GameState.AutoPauseManager.SetPausedByCombat(false);
  }

  show() {
    super.show();
    this.openedWithItems = !!this.container?.inventory?.length;
    this.setMode(MenuContainerMode.TAKE_ITEMS);
  }

  getSelectedContainer(){
    return this.mode == MenuContainerMode.TAKE_ITEMS ? this.container : GameState.InventoryManager;
  }

  /** Inventory list for the active mode (give mode excludes plot items). */
  getModeInventory(): Item[] {
    if(this.mode == MenuContainerMode.TAKE_ITEMS){
      const inv = this.container?.inventory;
      return Array.isArray(inv) ? inv : [];
    }
    return GameState.InventoryManager.getNonQuestInventory();
  }

  setMode(mode: MenuContainerMode){
    this.mode = mode;
    this.selectedItem = null;
    const switchTo = GameState.TLKManager.GetStringById(STR_SWITCH_TO).Value;
    switch(this.mode){
      case MenuContainerMode.TAKE_ITEMS:
        this.LBL_MESSAGE.setText(this.getTakeModeMessage());
        this.setOkCaption(GameState.TLKManager.GetStringById(STR_GET_ITEMS).Value);
        this.BTN_GIVEITEMS.setText(
          switchTo + ' ' + GameState.TLKManager.GetStringById(STR_GIVE_ITEMS).Value
        );
        break;
      case MenuContainerMode.GIVE_ITEMS:
        this.LBL_MESSAGE.setText(GameState.TLKManager.GetStringById(STR_ITEMS_AVAILABLE).Value);
        this.setOkCaption(GameState.TLKManager.GetStringById(STR_GIVE_ITEMS).Value);
        this.BTN_GIVEITEMS.setText(
          switchTo + ' ' + GameState.TLKManager.GetStringById(STR_GET_ITEMS).Value
        );
        break;
    }

    this.refreshItemList(false);
  }

  /** TSL says a body's inventory is empty rather than a container: a creature, its remains, or anything that is searched. */
  protected isSearchedTarget(): boolean {
    if(GameState.GameKey != GameEngineType.TSL) return false;
    if(this.container instanceof GameState.Module.Area.Creature) return true;
    const placeable = this.container as any;
    return !!placeable?.isBodyBag || !!placeable?.getAppearance?.()?.usesearch;
  }

  /** The heading for taking; it keeps to what was inside when the screen opened. */
  getTakeModeMessage(): string {
    if(!this.openedWithItems){
      if(this.isSearchedTarget()){
        return GameState.TLKManager.GetStringById(STR_TARGET_INVENTORY_EMPTY).Value;
      }
      return GameState.TLKManager.GetStringById(STR_CONTAINER_EMPTY).Value;
    }
    if(isMultiplayer()) return TAKE_HINT;
    return GameState.TLKManager.GetStringById(STR_CONTAINER_INVENTORY).Value;
  }

  setOkCaption(text: string){
    this.BTN_OK.setText(text);
    // K2 container_p mirrors the OK caption on LBL_OK
    this.LBL_OK?.setText?.(text);
  }

  refreshItemList(preserveSelection: boolean){
    const previous = preserveSelection ? this.selectedItem : null;
    this.LB_ITEMS.setProtoBuilder(GUIInventoryItem);
    const inventory = this.getModeInventory();
    // Everything is taken at once, so there is nothing to pick, except among several players.
    if(this.mode == MenuContainerMode.TAKE_ITEMS && !isMultiplayer()){
      this.selectedItem = null;
      this.LB_ITEMS.setItems(inventory, { requestNoSelect: true });
      return;
    }
    this.LB_ITEMS.setNoSelectMode(false);
    if(previous && inventory.indexOf(previous) >= 0){
      this.selectedItem = previous;
    }else if(inventory.length > 0){
      this.selectedItem = inventory[0];
    }else{
      this.selectedItem = null;
    }
    this.LB_ITEMS.setItems(inventory);
    if(this.selectedItem){
      const idx = inventory.indexOf(this.selectedItem);
      if(idx >= 0){
        this.LB_ITEMS.setSelectedIndex(idx);
      }
    }
  }

  /** The contents changed while the menu is open. */
  refreshContents(){
    if(this.mode != MenuContainerMode.TAKE_ITEMS){ return; }
    this.LBL_MESSAGE.setText(this.getTakeModeMessage());
    this.refreshItemList(true);
  }

  /** With other players, who may want some of it too, things can be taken one at a time. */
  takeItem(item: Item){
    if(!item || !this.container?.inventory?.includes(item)){ return; }
    if(isMultiplayerGuest()){
      sendOrder(makeOrder(OrderKind.TakeItem, { item: item.id }));
      return;
    }
    takeFrom(this.container, this.container.inventory, [item], GameState.PartyManager.party[0]);
    if(this.container.destroyed) this.close();
    else this.refreshContents();
  }

  /** Take everything and close. A container that opened empty just closes, even with something given to it since. */
  takeAllItems(){
    this.LB_ITEMS.setItems([]);
    if(isMultiplayerGuest()){
      sendOrder(makeOrder(OrderKind.TakeAll));
    }else if(this.openedWithItems && (
      this.container instanceof GameState.Module.Area.Placeable ||
      this.container instanceof GameState.Module.Area.Creature
    )){
      this.container.retrieveInventory();
    }
    // Do not placeable.close() here — this.close() → closeContainerObject() does it once.
    this.close();
  }

  /**
   * GiveItem — move count from party inventory into
   * the container. Shift holds the full stack (g_bShiftActionState).
   */
  giveItem(item: Item){
    if(this.mode != MenuContainerMode.GIVE_ITEMS || !item || !this.container){
      return;
    }
    const stack = item.getStackSize() | 0;
    if(stack <= 0){
      return;
    }
    const count = Mouse.shiftKey ? stack : 1;
    if(isMultiplayerGuest()){
      sendOrder(makeOrder(OrderKind.GiveItem, { item: item.id, value: count }));
      return;
    }
    const donated = GameState.InventoryManager.removeItem(item, count);
    if(!donated) return;
    notifyModuleItemLost(donated, GameState.PartyManager.getCurrentPlayer());
    // A donation that merges into a stack already in the container leaves
    // only that stack behind, so report the item the container now holds.
    const stored = this.container.addItem(donated) || donated;
    if(this.container instanceof GameState.Module.Area.Placeable){
      this.container.signalInventoryDisturbed(InventoryDisturbType.ADDED, stored, GameState.PartyManager.party[0]);
    }
    // Update bit flags → SetupGiveMode(1) refresh
    this.refreshItemList(true);
  }

  closeContainerObject(){
    this.LB_ITEMS.setItems([]);
    if(isMultiplayerGuest()){
      sendOrder(makeOrder(OrderKind.CloseContainer));
      return;
    }
    if(this.container instanceof GameState.Module.Area.Placeable && !isContainerInUse(this.container)){
      this.container.close(GameState.PartyManager.party[0]);
    }
  }

}
