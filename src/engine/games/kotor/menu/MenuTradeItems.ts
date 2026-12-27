import { MenuContainerMode } from "@core/enums/gui/MenuContainerMode";
import { MenuContainer } from "@engine/games/kotor/menu/MenuContainer";
import type { TradeOffer } from "@engine/games/TradeOffer";
import type { GUIControl } from "@engine/gui";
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
  private add: (item: Item) => void = () => {};

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(skipInit);
    // The container's own fill lets the game show through, and here that is another window.
    this.tGuiPanel.setFillTextureName('blackfill');
    // There is nothing to switch to, so the button above takes that one's place.
    this.BTN_GIVEITEMS.hide();
    const down = this.BTN_GIVEITEMS.extent.top - this.BTN_OK.extent.top;
    for(const control of [this.BTN_OK, this.LBL_OK]){
      if(!control) continue;
      control.extent.top += down;
      control.calculatePosition();
    }
    this._button_x = undefined;
  }

  openFor(offer: TradeOffer, add: (item: Item) => void): void {
    this.offer = offer;
    this.add = add;
    this.open();
  }

  show(): void {
    super.show();
    this.setMode(MenuContainerMode.GIVE_ITEMS);
    this.LBL_MESSAGE.setText('Items You Can Offer');
  }

  getModeInventory(): Item[] {
    return this.offer?.rest ?? [];
  }

  protected onSwitchMode(): void {}

  /** Clicks belong to the window on top. */
  getActiveControls(): GUIControl[] {
    return this.manager.MenuAmount?.isVisible() ? [] : super.getActiveControls();
  }

  giveItem(item: Item): void {
    if(item) this.add(item);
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
