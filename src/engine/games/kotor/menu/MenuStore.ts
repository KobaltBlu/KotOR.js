import { isMultiplayerGuest, sendOrder } from "@engine/multiplayer/multiplayerRole";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import { buyFromStore, sellToStore, StoreBuySellFlag, storeBuyPrice, storeSellPrice } from "@engine/items/storeTrade";
import { TRADE_MESSAGE_COLOR } from "@engine/games/tsl/messageColors";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import { GUIInventoryItem } from "@engine/gui/proto-item/GUIInventoryItem";
import { GUIItemEquipped } from "@engine/gui/proto-item/GUIItemEquipped";
import type { Creature, } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import type { Store } from "@engine/module/Store";
import { isSameItem } from "@engine/items/itemStacking";

import { isItem } from "@engine/module/guards/isItem";
import { isStore } from "@engine/module/guards/isStore";

/** CheckFilter modes (store_p filter buttons). */
export enum StoreFilter {
  ALL = 0,
  WEAPONS = 1,
  ARMOR = 2,
  MISC = 3,
}

/** Worn slots that hold a creature's own claws and hide. */
const NATURAL_SLOTS = ['CLAW1', 'CLAW2', 'CLAW3', 'HIDE'];

const TLK_CANT_AFFORD = 41950;
const TLK_CLOSE = 1582;
const TLK_INFINITE = 41951;
const TLK_CONFIRM_SELL = 41985;
const TLK_CONFIRM_BUY = 42020;

/** Armor / wearable slots used by CheckFilter case 2 (0x78b). */
const STORE_ARMOR_SLOTS =
  ModuleCreatureArmorSlot.HEAD |
  ModuleCreatureArmorSlot.ARMOR |
  ModuleCreatureArmorSlot.ARMS |
  ModuleCreatureArmorSlot.LEFTARMBAND |
  ModuleCreatureArmorSlot.RIGHTARMBAND |
  ModuleCreatureArmorSlot.IMPLANT |
  ModuleCreatureArmorSlot.BELT;

/**
 * MenuStore class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuStore.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuStore extends GameMenu {

  LB_INVITEMS: GUIListBox;
  LB_DESCRIPTION: GUIListBox;
  LB_SHOPITEMS: GUIListBox;
  LBL_BUYSELL: GUILabel;
  LBL_CREDITS_VALUE: GUILabel;
  LBL_CREDITS: GUILabel;
  LBL_COST_VALUE: GUILabel;
  LBL_COST: GUILabel;
  LBL_STOCK: GUILabel;
  LBL_STOCK_VALUE: GUILabel;
  BTN_Examine: GUIButton;
  BTN_Cancel: GUIButton;
  BTN_Accept: GUIButton;
  storeObject: Store;
  creature: Creature;
  bonusMarkUp: number = 0;
  bonusMarkDown: number = 0;
  sellMode: boolean = false;
  filter: StoreFilter = StoreFilter.ALL;

  constructor(){
    super();
    this.gui_resref = 'store';
    this.background = '1600x1200store';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.LB_SHOPITEMS?.setProtoBuilder?.(GUIInventoryItem);
      this.LB_INVITEMS?.setProtoBuilder?.(GUIInventoryItem);
      this.bindListSelection();

      this.BTN_Cancel?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });

      this.BTN_Examine?.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.getBuySellFlag() !== StoreBuySellFlag.BUY_AND_SELL){
          return;
        }
        this.sellMode = !this.sellMode;
        this.show();
      });

      this.BTN_Accept?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onAccept();
      });

      this._button_b = this.BTN_Cancel;
      this._button_a = this.BTN_Accept;
      this._button_x = this.BTN_Examine;
      resolve();
    });
  }

  /** Clamp bonus like OpenStore (−100..100). */
  static clampBonus(value: number): number {
    const n = value | 0;
    if(n > 100) return 100;
    if(n < -100) return -100;
    return n;
  }

  getBuySellFlag(): number {
    const flag = this.storeObject?.buySellFlag ?? StoreBuySellFlag.BUY_AND_SELL;
    if(flag === StoreBuySellFlag.BUY_ONLY || flag === StoreBuySellFlag.SELL_ONLY || flag === StoreBuySellFlag.BUY_AND_SELL){
      return flag;
    }
    return StoreBuySellFlag.BUY_AND_SELL;
  }

  /**
   * CheckFilter — equipableSlots masks.
   * WEAPONS: 0x30 (RIGHTHAND|LEFTHAND); ARMOR: 0x78b; MISC: no slots.
   */
  checkFilter(item: Item): boolean {
    if(!item){
      return false;
    }
    const slots = item.baseItem?.equipableSlots ?? 0;
    switch(this.filter){
      case StoreFilter.WEAPONS:
        return (slots & (ModuleCreatureArmorSlot.RIGHTHAND | ModuleCreatureArmorSlot.LEFTHAND)) !== 0;
      case StoreFilter.ARMOR:
        return (slots & STORE_ARMOR_SLOTS) !== 0;
      case StoreFilter.MISC:
        return slots === 0;
      case StoreFilter.ALL:
      default:
        return true;
    }
  }

  sortStoreItems(items: Item[]): Item[] {
    return items.slice().sort((a, b) => {
      const sa = a.baseItem?.storePanelSort ?? 0;
      const sb = b.baseItem?.storePanelSort ?? 0;
      if(sa !== sb) return sa - sb;
      return 0;
    });
  }

  /** Player pays: (MarkUp + bonusMarkUp) * GetCost / 100 */
  getItemBuyPrice(item: Item) {
    return storeBuyPrice(this.storeObject, item, this.bonusMarkUp);
  }

  /** Player receives: (MarkDown + bonusMarkDown) * GetCost / 100 */
  getItemSellPrice(item: Item) {
    return storeSellPrice(this.storeObject, item, this.bonusMarkDown);
  }

  setStoreObject(storeObject: Store){
    this.storeObject = storeObject;
  }

  setCustomerObject(creature: Creature){
    this.creature = creature;
  }

  setBonusMarkUp(bonusMarkUp: number = 0){
    this.bonusMarkUp = MenuStore.clampBonus(bonusMarkUp);
  }

  setBonusMarkDown(bonusMarkDown: number = 0){
    this.bonusMarkDown = MenuStore.clampBonus(bonusMarkDown);
  }

  /**
   * InitializeStoreType — BuySellFlag drives buy/sell and Examine visibility.
   */
  initializeStoreType(){
    const flag = this.getBuySellFlag();
    if(flag === StoreBuySellFlag.SELL_ONLY){
      this.sellMode = true;
      this.BTN_Examine?.hide();
    }else if(flag === StoreBuySellFlag.BUY_ONLY){
      this.sellMode = false;
      this.BTN_Examine?.hide();
    }else{
      this.sellMode = false;
      this.BTN_Examine?.show();
    }
  }

  protected hasMenuSounds(): boolean {
    return true;
  }

  open(){
    this.initializeStoreType();
    GameState.MenuManager.InGameBark?.close();
    super.open();
  }

  /** A trade above 50 credits a level of the leader asks first; selling never needs more than 250. */
  getExpensiveThreshold(forSell: boolean): number {
    const pc = GameState.PartyManager.party[0];
    if(!pc){
      return forSell ? 250 : 50;
    }
    const threshold = (pc.getTotalClassLevel() & 0xff) * 50;
    if(forSell){
      return threshold > 250 ? 250 : threshold;
    }
    return threshold;
  }

  countPartyOnHand(item: Item): number {
    let count = 0;
    for(const held of GameState.InventoryManager.getInventory()){
      if(isSameItem(held, item)) count += held.getStackSize?.() || 1;
    }
    const party = GameState.PartyManager.party || [];
    for(let p = 0; p < Math.min(3, party.length); p++){
      const member = party[p];
      if(!member?.equipment) continue;
      // Each worn slot counts once, and natural weapons and hides not at all.
      for(const [slot, equipped] of Object.entries(member.equipment as Record<string, Item | undefined>)){
        if(equipped && !NATURAL_SLOTS.includes(slot) && isSameItem(equipped, item)) count++;
      }
    }
    return count;
  }

  countStoreStock(item: Item): number {
    if(!this.storeObject) return 0;
    let count = 0;
    const inv = this.storeObject.getInventory();
    for(let i = 0; i < inv.length; i++){
      const storeItem = inv[i];
      if(!isSameItem(storeItem, item)) continue;
      if(storeItem.isInfinite?.()) return -1;
      count += storeItem.getStackSize?.() || 1;
    }
    return count;
  }

  setStockValueText(count: number, infinite: boolean = false){
    if(count < 0 || infinite){
      this.LBL_STOCK_VALUE?.setText(GameState.TLKManager.GetStringById(TLK_INFINITE).Value);
    }else{
      this.LBL_STOCK_VALUE?.setText(String(count));
    }
  }

  /**
   * OnControlEntered stock / on-hand labels.
   * K1: LBL_STOCK_VALUE is always the selected item's stack (or Infinite on that item).
   * K2 buy: STOCK = store item stack/Infinite; ONHAND = party matching count.
   * K2 sell: STOCK = store matching count; ONHAND = party possession of selected item.
   */
  updateSelectedItemLabels(item: Item | null | undefined){
    if(!item){
      this.LBL_COST_VALUE?.setText('');
      this.LBL_STOCK_VALUE?.setText('');
      this.setOnHandValue('');
      return;
    }

    const isTSL = GameState.GameKey == GameEngineType.TSL;

    if(this.sellMode){
      this.LBL_COST_VALUE?.setText(String(this.getItemSellPrice(item)));
      if(isTSL){
        // Store matching count only — do not use the player item's Infinite flag.
        this.setStockValueText(this.countStoreStock(item), false);
        this.setOnHandValue(String(this.countPartyOnHand(item)));
      }else{
        // K1 has no on-hand label — stock is the selected inventory stack.
        // Infinite is store-stock only; party items always show StackSize.
        this.setStockValueText(item.getStackSize?.() || 1, false);
        this.setOnHandValue('');
      }
    }else{
      this.LBL_COST_VALUE?.setText(String(this.getItemBuyPrice(item)));
      this.setStockValueText(item.getStackSize?.() || 1, !!item.isInfinite?.());
      this.setOnHandValue(String(this.countPartyOnHand(item)));
    }
  }

  /** K2 override sets LBL_ONHAND_VALUE; K1 store.gui has no on-hand control. */
  setOnHandValue(_value: string){
    // no-op in K1
  }

  /**
   * Moving a list's selection (pad, keys, hover) shows that item's
   * description and price, not only a click.
   */
  bindListSelection(){
    const onListSelected = (item: Item | GUIItemEquipped) => {
      if(item) this.onItemSelected(item);
    };
    if(this.LB_SHOPITEMS) this.LB_SHOPITEMS.onSelected = onListSelected;
    if(this.LB_INVITEMS) this.LB_INVITEMS.onSelected = onListSelected;
    // A double click buys or sells the item, as Accept does.
    if(this.LB_SHOPITEMS) this.LB_SHOPITEMS.onActivated = () => this.onAccept();
    if(this.LB_INVITEMS) this.LB_INVITEMS.onActivated = () => this.onAccept();
  }

  onItemSelected(node: Item | GUIItemEquipped){
    const item = node instanceof GUIItemEquipped ? node.node : node;
    this.updateSelectedItemLabels(item);
    this.LB_DESCRIPTION.setItem(item.getPropertyDescription());
    this.LB_DESCRIPTION.show();
  }

  /**
   * SellItem — infinite store stock is copied with Infinite cleared
   * and StackSize=1 before AcquireItem.
   */
  buyItem(item: Item){
    if(!this.storeObject) return;
    if(isMultiplayerGuest()){
      sendOrder(makeOrder(OrderKind.Buy, { item: item.id }));
      return;
    }
    if(!buyFromStore(this.storeObject, item, this.bonusMarkUp)) return;
    this.playGuiSound('gui_invadd');
    this.LBL_CREDITS_VALUE?.setText(String(GameState.PartyManager.Gold || 0));
    this.show();
  }

  sellItem(item: Item){
    if(!this.storeObject) return;
    if(isMultiplayerGuest()){
      sendOrder(makeOrder(OrderKind.Sell, { item: item.id }));
      return;
    }
    this.playGuiSound('gui_invdrop');
    sellToStore(this.storeObject, item, this.bonusMarkDown);
    this.LBL_CREDITS_VALUE?.setText(String(GameState.PartyManager.Gold || 0));
    this.show();
  }

  /**
   * Trade, then put the list back where it was, on the same row or the last
   * one. Buying in TSL goes to the first row instead.
   */
  protected tradeKeepingPlace(list: GUIListBox, trade: () => void, keepRow = true){
    const top = list.topVisibleIndex;
    const row = list.selectionIndex;
    trade();
    list.setTopVisible(top);
    if(keepRow) list.setSelectedIndex(Math.min(row, list.children.length - 1));
  }

  protected askExpensive(strRef: number, threshold: number, onOk: () => void){
    const text = GameState.TLKManager.GetStringById(strRef).Value.replace(/<CUSTOM0>/g, String(threshold));
    GameState.MenuManager.InGameConfirm.setMessageColors?.(TRADE_MESSAGE_COLOR);
    GameState.MenuManager.InGameConfirm.showConfirmString(text, onOk);
  }

  onAccept(){
    if(!this.storeObject) return;

    if(!this.sellMode){
      const selected = this.LB_SHOPITEMS?.selectedItem?.node;
      if(!isItem(selected)){
        return;
      }
      const item = selected as Item;
      const price = this.getItemBuyPrice(item);
      if(GameState.PartyManager.Gold < price){
        GameState.MenuManager.InGameConfirm.setMessageColors?.(TRADE_MESSAGE_COLOR);
        GameState.MenuManager.InGameConfirm.fromStringRef(TLK_CANT_AFFORD, GameState.GameKey == GameEngineType.TSL ? undefined : TLK_CLOSE);
        return;
      }
      const threshold = this.getExpensiveThreshold(false);
      const keepRow = GameState.GameKey != GameEngineType.TSL;
      const buy = () => this.tradeKeepingPlace(this.LB_SHOPITEMS, () => this.buyItem(item), keepRow);
      if(price > threshold){
        this.askExpensive(TLK_CONFIRM_BUY, threshold, buy);
        return;
      }
      buy();
      return;
    }

    const selected = this.LB_INVITEMS?.selectedItem?.node;
    if(!isItem(selected)){
      return;
    }
    const item = selected as Item;
    const price = this.getItemSellPrice(item);
    const threshold = this.getExpensiveThreshold(true);
    const sell = () => this.tradeKeepingPlace(this.LB_INVITEMS, () => this.sellItem(item));
    if(price > threshold){
      this.askExpensive(TLK_CONFIRM_SELL, threshold, sell);
      return;
    }
    sell();
  }

  getFilteredShopInventory(): Item[] {
    const inv = (this.storeObject?.getInventory() || []).filter((item) => this.checkFilter(item));
    return this.sortStoreItems(inv);
  }

  getFilteredSellInventory(): (Item | GUIItemEquipped)[] {
    const inv = GameState.InventoryManager.getSellableInventory().filter((item) => this.checkFilter(item));
    // Infinite is store-stock only; clear any leaked flags on party items before display.
    for(let i = 0; i < inv.length; i++){
      if(inv[i].isInfinite?.()){
        inv[i].setInfinite?.(0);
      }
    }
    return this.sortStoreItems(inv);
  }

  /** Another player bought or sold something: the lists change, but not what is picked in them. */
  refreshLists(): void {
    const list = this.sellMode ? this.LB_INVITEMS : this.LB_SHOPITEMS;
    const picked = list?.selectedItem?.node;
    const { scroll } = list;
    this.show();
    const items = this.sellMode ? this.getFilteredSellInventory() : this.getFilteredShopInventory();
    const at = isItem(picked) ? items.indexOf(picked as Item) : -1;
    if(at < 0) return;
    list.setItems(items, { getItemOptions: (item: Item) => ({ onClick: () => this.onItemSelected(item) }), selectIndex: at } as any);
    list.scroll = scroll;
    list.updateList?.();
    this.onItemSelected(items[at]);
  }

  show() {
    super.show();
    if (isStore(this.storeObject)) {
      this.LB_DESCRIPTION.setItem(null);
      this.LB_DESCRIPTION.hide();
      this.LB_INVITEMS.hide();
      this.LB_SHOPITEMS.hide();
      if (this.sellMode) {
        this.BTN_Examine.setText(GameState.TLKManager.GetStringById(41937).Value);
        this.LBL_COST.setText(GameState.TLKManager.GetStringById(41945).Value);
        this.LBL_BUYSELL.setText(GameState.TLKManager.GetStringById(32130).Value);
        this.BTN_Accept.setText(GameState.TLKManager.GetStringById(32130).Value);
        const inv = this.getFilteredSellInventory();
        this.LB_INVITEMS.setItems(inv, {
          getItemOptions: (item: Item) => ({
            onClick: () => {
              this.onItemSelected(item);
            }
          }),
          selectIndex: 0,
        } as any);
        this.LB_INVITEMS.show();
        const first = inv[0];
        if(first){
          this.onItemSelected(first);
        }else{
          this.updateSelectedItemLabels(null);
        }
      } else {
        this.BTN_Examine.setText(GameState.TLKManager.GetStringById(41938).Value);
        this.LBL_COST.setText(GameState.TLKManager.GetStringById(41943).Value);
        this.LBL_BUYSELL.setText(GameState.TLKManager.GetStringById(32132).Value);
        this.BTN_Accept.setText(GameState.TLKManager.GetStringById(32132).Value);
        const inv = this.getFilteredShopInventory();
        this.LB_SHOPITEMS.setItems(inv, {
          getItemOptions: (item: Item) => ({
            onClick: () => {
              this.onItemSelected(item);
            }
          }),
          selectIndex: 0,
        } as any);
        this.LB_SHOPITEMS.show();
        const first = inv[0];
        if(first){
          this.onItemSelected(first);
        }else{
          this.updateSelectedItemLabels(null);
        }
      }
      this.LBL_CREDITS_VALUE.setText(String(GameState.PartyManager.Gold || 0));
    } else {
      this.close();
    }
  }
  
}
