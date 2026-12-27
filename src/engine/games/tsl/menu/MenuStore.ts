import { TRADE_MESSAGE_COLOR } from "@engine/games/tsl/messageColors";
import type { PadControlGlyph } from "@engine/gui/GameMenu";
import type { GUILabel, GUIListBox, GUIButton } from "@engine/gui";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { GUIItemEquipped } from "@engine/gui/proto-item/GUIItemEquipped";
import type { Item } from "@engine/module/Item";
import { GameState } from "@engine/runtime/GameState";
import { MenuStore as K1_MenuStore, StoreFilter } from "@engine/games/kotor/menu/MenuStore";

/** Selling something the leader wears. */
const TLK_CONFIRM_SELL_WORN = 105896;
const TLK_CANT_SELL_WORN = 125628;

/** Filter text: the one picked, and the rest. */
const FILTER_COLOR_PICKED = { r: 1, g: 1, b: 0 };
const FILTER_COLOR_IDLE = { r: 0.64, g: 0.53, b: 0.18 };

const WORN_SLOT_BITS = 20;
const CREATURE_SLOTS =
  ModuleCreatureArmorSlot.CLAW1 |
  ModuleCreatureArmorSlot.CLAW2 |
  ModuleCreatureArmorSlot.CLAW3 |
  ModuleCreatureArmorSlot.HIDE;

/** The accept button has its own strings here; 32130/32132 only title the list. */
const TLK_BUY_ITEM = 125552;
const TLK_SELL_ITEM = 125553;

/**
 * MenuStore class — TSL store_p; buy/sell handlers inherited from K1.
 * Wires filter buttons and LBL_ONHAND_VALUE.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuStore.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuStore extends K1_MenuStore {

  declare LBL_BAR5: GUILabel;
  declare LB_INVITEMS: GUIListBox;
  declare LB_DESCRIPTION: GUIListBox;
  declare LB_SHOPITEMS: GUIListBox;
  declare LBL_BUYSELL: GUILabel;
  declare LBL_CREDITS: GUILabel;
  declare LBL_COST: GUILabel;
  declare LBL_STOCK: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare LBL_BAR4: GUILabel;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_FILTER: GUILabel;
  declare BTN_Cancel: GUIButton;
  declare BTN_Accept: GUIButton;
  declare BTN_Examine: GUIButton;
  declare LBL_COST_VALUE: GUILabel;
  declare LBL_CREDITS_VALUE: GUILabel;
  declare LBL_STOCK_VALUE: GUILabel;
  declare LBL_ONHAND: GUILabel;
  declare LBL_ONHAND_VALUE: GUILabel;
  declare BTN_ALL: GUIButton;
  declare BTN_WEAPONS: GUIButton;
  declare BTN_ARMOR: GUIButton;
  declare BTN_MISC: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'store_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(skipInit);
    if(skipInit) return;

    this.BTN_ALL?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setStoreFilter(StoreFilter.ALL);
    });
    this.BTN_WEAPONS?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setStoreFilter(StoreFilter.WEAPONS);
    });
    this.BTN_ARMOR?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setStoreFilter(StoreFilter.ARMOR);
    });
    this.BTN_MISC?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setStoreFilter(StoreFilter.MISC);
    });
  }

  /** Every visit starts with everything on show. */
  open(){
    this.filter = StoreFilter.ALL;
    super.open();
  }

  /** What the leader wears comes first, then the bag. */
  getFilteredSellInventory(): (Item | GUIItemEquipped)[] {
    const leader = GameState.PartyManager.party[0];
    const worn: GUIItemEquipped[] = [];
    for(let bit = 0; leader && bit < WORN_SLOT_BITS; bit++){
      const slot = 1 << bit;
      if(slot & CREATURE_SLOTS) continue;
      const item = leader.GetItemInSlot(slot);
      if(item && !item.plot && this.checkFilter(item)) worn.push(new GUIItemEquipped(item));
    }
    return [...worn, ...super.getFilteredSellInventory()];
  }

  onAccept(){
    const selected = this.sellMode ? this.LB_INVITEMS?.selectedItem?.node : undefined;
    if(this.storeObject && selected instanceof GUIItemEquipped){
      this.sellWornItem(selected.node);
      return;
    }
    super.onAccept();
  }

  /** Worn items always ask, whatever the price, unless the slot can't be emptied. */
  protected sellWornItem(item: Item){
    const leader = GameState.PartyManager.party[0];
    let slot = 0;
    for(let bit = 0; bit < WORN_SLOT_BITS && !slot; bit++){
      if(leader.GetItemInSlot(1 << bit) === item) slot = 1 << bit;
    }
    if(!slot) return;
    const locked = leader.creatureAppearance?.equipslotslocked ?? 0;
    if(locked !== -1 && (locked & slot)){
      GameState.MenuManager.InGameConfirm.setMessageColors?.(TRADE_MESSAGE_COLOR);
      GameState.MenuManager.InGameConfirm.fromStringRef(TLK_CANT_SELL_WORN);
      return;
    }
    GameState.MenuManager.InGameConfirm.setMessageColors?.(TRADE_MESSAGE_COLOR);
    GameState.MenuManager.InGameConfirm.showConfirmDialog(TLK_CONFIRM_SELL_WORN, () => {
      leader.unequipSlot(slot);
      // Taken off, it may have joined a stack already in the bag.
      const bag = GameState.InventoryManager.getInventory();
      const held = bag.includes(item) ? item : GameState.InventoryManager.getItemByTag(item.getTag());
      if(held) this.sellItem(held);
    });
  }

  setStoreFilter(filter: StoreFilter){
    this.filter = filter;
    this.updateFilterButtons();
    this.show();
  }

  updateFilterButtons(){
    const buttons: [GUIButton, StoreFilter][] = [
      [this.BTN_ALL, StoreFilter.ALL],
      [this.BTN_WEAPONS, StoreFilter.WEAPONS],
      [this.BTN_ARMOR, StoreFilter.ARMOR],
      [this.BTN_MISC, StoreFilter.MISC],
    ];
    for(const [btn, filter] of buttons){
      if(!btn) continue;
      btn.pulsing = false;
      const c = this.filter === filter ? FILTER_COLOR_PICKED : FILTER_COLOR_IDLE;
      btn.defaultColor?.setRGB?.(c.r, c.g, c.b);
      btn.setTextColor?.(c.r, c.g, c.b);
    }
  }

  setOnHandValue(value: string){
    this.LBL_ONHAND_VALUE?.setText(value);
  }

  show(){
    this.updateFilterButtons();
    super.show();
    if(this.bVisible){
      this.BTN_Accept?.setText(GameState.TLKManager.GetStringById(this.sellMode ? TLK_SELL_ITEM : TLK_BUY_ITEM).Value);
    }
  }

  private padFilterButtons(): GUIButton[] {
    return [this.BTN_ALL, this.BTN_WEAPONS, this.BTN_ARMOR, this.BTN_MISC];
  }

  /** Y cycles the item filter. */
  triggerControllerYPress() {
    this.padStepButtons(this.padFilterButtons(), this.filter, 1, true);
  }

  /** D-pad up / down step the filter. */
  triggerControllerDUpPress() {
    this.padStepButtons(this.padFilterButtons(), this.filter, -1, false);
  }

  triggerControllerDDownPress() {
    this.padStepButtons(this.padFilterButtons(), this.filter, 1, false);
  }

  /** Left stick moves through the items. */
  triggerControllerLStickYPress(positive = false) {
    this.padNavigate(positive ? 'down' : 'up');
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    // On the Filter label, where the console layout puts it, clear of the filter names.
    this.addPadGlyph(glyphs, 'y', this.LBL_FILTER ?? this.padFilterButtons()[this.filter]);
    return glyphs;
  }

}
