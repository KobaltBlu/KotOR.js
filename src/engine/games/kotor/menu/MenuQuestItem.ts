import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import { GUIInventoryItem } from "@engine/gui/protoitem/GUIInventoryItem";
import { Item } from "@engine/module/Item";
import {
  InventoryFilter,
  checkInventoryFilter,
  type InventoryListNode,
  unwrapInventoryListNode,
} from "@engine/games/inventory-menu-utils";

/**
 * MenuQuestItem class.
 *
 * K1's quest items, opened from the journal's Quest Items button (X on a pad).
 * It sits over the journal, which stays drawn underneath, and lists the plot
 * items in the player's bag.
 *
 * @file MenuQuestItem.ts
 */
export class MenuQuestItem extends GameMenu {

  LB_ITEM_DESCRIPTION: GUIListBox;
  LB_ITEMS: GUIListBox;
  LBL_TITLE: GUILabel;
  BTN_BACK: GUIButton;

  selected: InventoryListNode | undefined;

  constructor(){
    super();
    this.gui_resref = 'questitem';
    this.background = '';
    this.voidFill = false;
    // Drawn over the journal.
    this.isOverlayGUI = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.BTN_BACK?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_BACK;

      this.LB_ITEMS?.setProtoBuilder?.(GUIInventoryItem);
      if(this.LB_ITEMS){
        this.LB_ITEMS.onSelected = (item: InventoryListNode) => {
          this.selected = item;
          this.UpdateSelected();
        };
      }

      resolve();
    });
  }

  /**
   * List the plot items in the bag, selecting the first.
   * Equipped plot items are left out.
   */
  populateItemListBox(){
    const pc = GameState.PartyManager?.party?.[0];
    const bag = GameState.InventoryManager?.getInventory?.() || [];
    const nodes: Item[] = [];
    for(let i = 0; i < bag.length; i++){
      const item = bag[i];
      if(!item) continue;
      if(!checkInventoryFilter(item, pc, InventoryFilter.QUEST, false)) continue;
      nodes.push(item);
    }

    this.LB_ITEMS?.setItems(nodes, {
      selectIndex: nodes.length ? 0 : -1,
    });

    if(!nodes.length){
      this.selected = undefined;
      this.LB_ITEM_DESCRIPTION?.setItem('');
    }else{
      this.selected = (this.LB_ITEMS?.children?.[0]?.node ?? nodes[0]) as InventoryListNode;
      this.UpdateSelected();
    }
  }

  /** Describe the selected item. */
  UpdateSelected(){
    const item = unwrapInventoryListNode(this.selected);
    if(item instanceof Item){
      this.LB_ITEM_DESCRIPTION?.setItem(item.getPropertyDescription());
    }else{
      this.LB_ITEM_DESCRIPTION?.setItem('');
    }
  }

  show(){
    super.show();
    this.populateItemListBox();
  }

  /** The right stick scrolls the description. */
  triggerControllerRStickYPress(positive = false) {
    if (positive) {
      this.LB_ITEM_DESCRIPTION?.scrollUp();
    } else {
      this.LB_ITEM_DESCRIPTION?.scrollDown();
    }
  }
}
