import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUILabel, GUIButton, GUIListBox, GUIControl } from "@engine/gui";
import { MenuInventory as K1_MenuInventory } from "@engine/games/kotor/menu/MenuInventory";
import type { GFFObject } from "@core/resource/GFFObject";
import { addGiveButtons } from "@engine/games/giveButtons";
import { TSL_TEXT_PALETTE } from "@engine/gui/guiTextPalette";
import { GUIInventoryItem } from "@engine/gui/proto-item/GUIInventoryItem";
import {
  InventoryFilter,
  getCurrentInventoryFilter,
  leaveInventoryRow,
  setCurrentInventoryFilter,
  type InventoryListNode,
} from "@engine/games/inventoryMenu";

/** COLOR_YELLOW for active K2 filter buttons. */
const FILTER_COLOR_YELLOW = { r: 1, g: 1, b: 0 };

/**
 * MenuInventory class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuInventory.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuInventory extends K1_MenuInventory {

  declare LBL_BAR6: GUILabel;
  declare LBL_FILTER: GUILabel;
  declare LBL_INV: GUILabel;
  declare LBL_CREDITS: GUILabel;
  declare BTN_USEITEM: GUIButton;
  declare LBL_BAR1: GUILabel;
  declare BTN_ALL: GUIButton;
  declare LBL_BAR2: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare LBL_BAR4: GUILabel;
  declare LBL_BAR5: GUILabel;
  declare LBL_CREDITS_VALUE: GUILabel;
  declare BTN_DATAPADS: GUIButton;
  declare BTN_WEAPONS: GUIButton;
  declare BTN_ARMOR: GUIButton;
  declare BTN_USEABLE: GUIButton;
  declare BTN_MISC: GUIButton;
  declare BTN_QUESTS: GUIButton;
  declare BTN_EXIT: GUIButton;
  declare LB_ITEMS: GUIListBox;
  declare LB_DESCRIPTION: GUIListBox;

  constructor(){
    super();
    this.gui_resref = 'inventory_p';
    this.background = 'blackfill';
    this.voidFill = true;
    this.isK2Inventory = true;
  }

  protected onMenuGFFLoaded(gff: GFFObject): void {
    addGiveButtons(gff, 'BTN_EXIT', { left: 410, top: 407, width: 300, height: 27 });
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_EXIT;
      this._button_a = this.BTN_USEITEM;

      this.BTN_ALL.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setFilter(InventoryFilter.ALL);
      });

      this.BTN_DATAPADS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setFilter(InventoryFilter.DATAPADS);
      });

      this.BTN_WEAPONS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setFilter(InventoryFilter.WEAPONS);
      });

      this.BTN_ARMOR.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setFilter(InventoryFilter.ARMOR);
      });

      this.BTN_USEABLE.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setFilter(InventoryFilter.USEABLE_K2);
      });

      this.BTN_QUESTS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setFilter(InventoryFilter.QUESTS_K2);
      });

      this.BTN_MISC.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setFilter(InventoryFilter.MISC_K2);
      });

      this.LB_ITEMS.setProtoBuilder(GUIInventoryItem);
      this.LB_ITEMS.onSelected = (item: InventoryListNode, row: GUIControl) => {
        if(this.activeRow !== row) leaveInventoryRow(this.LB_ITEMS, this.activeRow);
        this.activeRow = row;
        this.selected = item;
        this.UpdateSelected();
      }
      this.LB_ITEMS.onActivated = () => this.useSelectedItem();

      this.BTN_USEITEM?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.useSelectedItem();
      });

      // leaves GFF PADDING (inventory_p.gui LB_ITEMS); do not force 5.
      this.LB_ITEMS.offset.x = 0;
      this.wireGiveButtons();
      resolve();
    });
  }

  private activeRow: GUIControl | undefined;

  hide(){
    super.hide();
    this.activeRow = undefined;
  }

  /** Set the category and highlight its button. */
  setFilter(filter: InventoryFilter){
    setCurrentInventoryFilter(filter);
    this.updateFilterButton();
    this.populateItemListBox();
  }

  updateFilterButton() {
    const filter = getCurrentInventoryFilter();
    const buttons: [GUIButton, InventoryFilter][] = [
      [this.BTN_ALL, InventoryFilter.ALL],
      [this.BTN_DATAPADS, InventoryFilter.DATAPADS],
      [this.BTN_WEAPONS, InventoryFilter.WEAPONS],
      [this.BTN_ARMOR, InventoryFilter.ARMOR],
      [this.BTN_USEABLE, InventoryFilter.USEABLE_K2],
      [this.BTN_QUESTS, InventoryFilter.QUESTS_K2],
      [this.BTN_MISC, InventoryFilter.MISC_K2],
    ];

    for(const [btn, btnFilter] of buttons){
      if(!btn) continue;
      const active = filter === btnFilter;
      btn.pulsing = false;
      const c = active ? FILTER_COLOR_YELLOW : TSL_TEXT_PALETTE.standard;
      btn.setTextColor?.(c.r, c.g, c.b);
      if(btn.defaultColor){
        btn.defaultColor.setRGB(c.r, c.g, c.b);
      }
    }
  }

  filterInventory(){
    this.populateItemListBox();
  }

  show() {
    // inventory_p has no portrait, party-change or filter-cycle controls; the
    // filter stays as it was last set.
    GameMenu.prototype.show.call(this);
    this.manager.MenuTop.LBLH_INV.onHoverIn();
    this.selectedControl = this.LB_ITEMS;
    this.updateFilterButton();
    this.updateGiveButtons();
    this.populateItemListBox();
    this.LBL_CREDITS_VALUE?.setText(String(GameState.PartyManager.Gold));
    GameState.TutorialManager?.showWindow?.(20);
  }
  

  private padFilterButtons(): [GUIButton, InventoryFilter][] {
    return [
      [this.BTN_ALL, InventoryFilter.ALL],
      [this.BTN_DATAPADS, InventoryFilter.DATAPADS],
      [this.BTN_WEAPONS, InventoryFilter.WEAPONS],
      [this.BTN_ARMOR, InventoryFilter.ARMOR],
      [this.BTN_USEABLE, InventoryFilter.USEABLE_K2],
      [this.BTN_QUESTS, InventoryFilter.QUESTS_K2],
      [this.BTN_MISC, InventoryFilter.MISC_K2],
    ];
  }

  private stepPadFilter(step: number) {
    const order = this.padFilterButtons();
    const at = order.findIndex(([, filter]) => filter === getCurrentInventoryFilter());
    this.padStepButtons(order.map(([btn]) => btn), at, step);
  }

  /** D-pad up / down change the item filter. */
  triggerControllerDUpPress() {
    this.stepPadFilter(-1);
  }

  triggerControllerDDownPress() {
    this.stepPadFilter(1);
  }

  /** Left stick moves through the items. */
  triggerControllerLStickYPress(positive = false) {
    this.padNavigate(positive ? 'down' : 'up');
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    // On the Filter label, where the console layout puts it, clear of the filter names.
    this.addPadGlyph(glyphs, 'dpad_vertical', this.LBL_FILTER);
    return glyphs;
  }

}
