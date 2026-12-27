import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { Mouse } from "@engine/controls/Mouse";
import { TradeOffer } from "@engine/games/tradeOffer";
import { GameMenu } from "@engine/gui";
import type { GUIButton, GUILabel, GUIListBox } from "@engine/gui";
import { GUIInventoryItem } from "@engine/gui/proto-item/GUIInventoryItem";
import type { Item } from "@engine/module/Item";
import { GameState } from "@engine/runtime/GameState";

/**
 * MenuTrade class.
 *
 * Two players' offers side by side. The layout comes with the multiplayer mod,
 * one for each game with the same controls in it.
 *
 * @file MenuTrade.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuTrade extends GameMenu {

  LBL_TITLE: GUILabel;
  LBL_YOUSTATE: GUILabel;
  LBL_THEMSTATE: GUILabel;
  LB_OFFER: GUIListBox;
  LB_THEIRS: GUIListBox;
  LBL_OFFERVAL: GUILabel;
  LBL_THEIRVAL: GUILabel;
  LB_DESCRIPTION: GUIListBox;
  BTN_LESS: GUIButton;
  BTN_MORE: GUIButton;
  BTN_AddItems: GUIButton;
  BTN_Accept: GUIButton;
  BTN_Cancel: GUIButton;

  private partner = '';
  private accepted = false;
  private offer = this.newOffer();

  constructor(){
    super();
    this.gui_resref = 'mp_trade';
    this.background = '';
    this.voidFill = false;
    this.isOverlayGUI = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    const onClick = (button: GUIButton, act: () => void) => button.addEventListener('click', (e) => {
      e.stopPropagation();
      act();
    });
    onClick(this.BTN_AddItems, () => void this.manager.openTradeItems(this.offer, () => this.changed()));
    onClick(this.BTN_Accept, () => {
      this.accepted = true;
      this.refresh();
    });
    onClick(this.BTN_Cancel, () => this.close());
    onClick(this.BTN_LESS, () => {
      this.offer.fewerCredits();
      this.changed();
    });
    onClick(this.BTN_MORE, () => {
      this.offer.moreCredits();
      this.changed();
    });
    for(const list of [this.LB_OFFER, this.LB_THEIRS]){
      list.setProtoBuilder(GUIInventoryItem);
      list.onSelected = (item: Item) => this.LB_DESCRIPTION.setItem(item.getPropertyDescription());
    }
    this.LB_OFFER.onClicked = (item: Item) => {
      this.offer.add(item.id, Mouse.shiftKey ? -item.getStackSize() : -1);
      this.changed();
    };
    this._button_a = this.BTN_Accept;
    this._button_b = this.BTN_Cancel;
    this._button_x = this.BTN_AddItems;
  }

  private newOffer(): TradeOffer {
    return new TradeOffer(() => GameState.InventoryManager.getNonQuestInventory(), () => GameState.PartyManager.Gold);
  }

  openFor(partner: string): void {
    this.partner = partner;
    this.accepted = false;
    this.offer = this.newOffer();
    this.open();
  }

  show(): void {
    super.show();
    this.LBL_TITLE.setText(`Trade with ${this.partner}`);
    this.LB_THEIRS.setItems([]);
    this.LBL_THEIRVAL.setText('0 credits');
    this.LBL_THEMSTATE.setText('');
    this.LB_DESCRIPTION.setItems([]);
    this.refresh();
  }

  close(): void {
    const { MenuTradeItems } = this.manager;
    if(MenuTradeItems?.isVisible()) MenuTradeItems.close();
    super.close();
  }

  /** Nobody is held to an offer that has changed since. */
  private changed(): void {
    this.accepted = false;
    this.refresh();
  }

  private refresh(): void {
    this.LB_OFFER.setItems(this.offer.offered);
    this.LBL_OFFERVAL.setText(`${this.offer.credits} of ${GameState.PartyManager.Gold} credits`);
    this.LBL_YOUSTATE.setText(this.accepted ? 'Accepted' : '');
  }

  triggerControllerDLeftPress() {
    this.BTN_LESS?.click();
  }

  triggerControllerDRightPress() {
    this.BTN_MORE?.click();
  }

  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'dpad_left', this.BTN_LESS);
    this.addPadGlyph(glyphs, 'dpad_right', this.BTN_MORE);
    return glyphs;
  }
}
