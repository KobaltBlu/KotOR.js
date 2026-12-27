import { MenuContainerMode } from "@core/enums/gui/MenuContainerMode";
import { Mouse } from "@engine/controls/Mouse";
import { MenuContainer } from "@engine/games/kotor/menu/MenuContainer";
import type { TradeOffer } from "@engine/games/tradeOffer";
import type { Item } from "@engine/module/Item";

/**
 * MenuTradeItems class.
 *
 * The container's window in its give mode, over the trade window: what is
 * given goes into the player's offer.
 *
 * @file MenuTradeItems.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuTradeItems extends MenuContainer {

  private offer?: TradeOffer;
  private changed: () => void = () => {};

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(skipInit);
    // The container's own fill lets the game show through, and here that is another window.
    this.tGuiPanel.setFillTextureName('blackfill');
  }

  openFor(offer: TradeOffer, changed: () => void): void {
    this.offer = offer;
    this.changed = changed;
    this.open();
  }

  show(): void {
    super.show();
    this.setMode(MenuContainerMode.GIVE_ITEMS);
    this.LBL_MESSAGE.setText('Items You Can Offer');
    this.BTN_GIVEITEMS.setText('Give All');
  }

  getModeInventory(): Item[] {
    return this.offer?.rest ?? [];
  }

  /** There is nothing to switch to here, so the button gives the whole stack. */
  protected onSwitchMode(): void {
    this.give(this.selectedItem, this.selectedItem?.getStackSize());
  }

  giveItem(item: Item): void {
    this.give(item, Mouse.shiftKey ? item?.getStackSize() : 1);
  }

  private give(item: Item | undefined, count = 0): void {
    if(!item || !this.offer) return;
    this.offer.add(item.id, count);
    this.refreshItemList(true);
    this.changed();
  }

  refreshItemList(preserveSelection: boolean): void {
    const picked = preserveSelection ? this.selectedItem?.id : undefined;
    super.refreshItemList(false);
    const items = this.LB_ITEMS.listItems as Item[];
    const index = items.findIndex(({ id }) => id === picked);
    if(index < 0) return;
    this.selectedItem = items[index];
    this.LB_ITEMS.setSelectedIndex(index);
  }

  closeContainerObject(): void {
    this.LB_ITEMS.setItems([]);
  }
}
