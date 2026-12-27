import { releaseStoredCompanions } from "@engine/games/companionGear";
import { GameMenu } from "@engine/gui";
import type { GUIButton, GUILabel, GUIListBox } from "@engine/gui";
import { GUIWorkbenchItem } from "@engine/gui/proto-item/GUIWorkbenchItem";
import { GameState } from "@engine/runtime/GameState";
import type { Item } from "@engine/module/Item";
import { MenuUpgradeSelect as K1_MenuUpgradeSelect } from "@engine/games/kotor/menu/MenuUpgradeSelect";
import {
  UpgradeCategory,
  collectUpgradableItems,
  getUpgradableType,
  tlk,
  keyToCategory,
  type UpgradeCategoryKey,
  type UpgradeItemSource,
} from "@engine/games/itemUpgrade";

/**
 * MenuUpgradeSelect class — TSL upgradesel_p combined filter/item selector.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuUpgradeSelect.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
/** GUI string shown when an item has no description. */
const TLK_NO_DESCRIPTION = 0x7dac;
/** COLOR_YELLOW for the picked filter. */
const FILTER_COLOR_YELLOW = { r: 1, g: 1, b: 0 };

export class MenuUpgradeSelect extends K1_MenuUpgradeSelect {

  declare BTN_RANGED: GUIButton;
  declare BTN_LIGHTSABER: GUIButton;
  declare BTN_MELEE: GUIButton;
  declare BTN_ARMOR: GUIButton;
  declare LBL_TITLE: GUILabel;
  declare BTN_UPGRADEITEMS: GUIButton;
  declare BTN_BACK: GUIButton;
  declare BTN_CREATEITEMS: GUIButton;
  declare LB_DESCRIPTION: GUIListBox;
  declare LB_UPGRADELIST: GUIListBox;
  declare BTN_ALL: GUIButton;
  declare LBL_TITLE2: GUILabel;

  filterCategory: UpgradeCategoryKey | 'ALL' = 'ALL';
  /** Each filter button's own text colour, restored when it is no longer picked. */
  filterBaseColors = new Map<GUIButton, { r: number; g: number; b: number }>();
  sources: UpgradeItemSource[] = [];
  selectedItem: Item;

  constructor(){
    super();
    this.gui_resref = 'upgradesel_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.LB_UPGRADELIST?.setProtoBuilder?.(GUIWorkbenchItem);
      if(this.LB_UPGRADELIST){
        // The highlighted entry's description.
        this.LB_UPGRADELIST.onSelected = (item: Item) => {
          this.onItemEntered(item);
        };
        // A double click on an entry opens it at the workbench.
        this.LB_UPGRADELIST.onActivated = (item: Item) => {
          this.onItemEntered(item);
          this.openSelectedItem();
        };
      }

      this.BTN_ALL?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onFilterPicked('ALL');
      });
      this.BTN_RANGED?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onFilterPicked('RANGED');
      });
      this.BTN_LIGHTSABER?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onFilterPicked('LIGHTSABER');
      });
      this.BTN_MELEE?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onFilterPicked('MELEE');
      });
      this.BTN_ARMOR?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onFilterPicked('ARMOR');
      });

      this.BTN_UPGRADEITEMS?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openSelectedItem();
      });

      this.BTN_CREATEITEMS?.addEventListener('click', (e) => {
        e.stopPropagation();
        GameState.MenuManager.MenuComponent?.open({
          character: this.skillCharacter,
          createItemString: this.createItemString,
        });
      });

      this.BTN_BACK?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_BACK;
      this._button_a = this.BTN_UPGRADEITEMS;
      this._button_x = this.BTN_CREATEITEMS;
      resolve();
    });
  }

  onFilterPicked(filter: UpgradeCategoryKey | 'ALL') {
    this.filterCategory = filter;
    this.updateFilterButtons();
    this.populateItemList();
  }

  /** UpdateFilterButtons: every filter stays usable; only the picked one is highlighted. */
  updateFilterButtons() {
    const filters: [GUIButton, UpgradeCategoryKey | 'ALL'][] = [
      [this.BTN_ALL, 'ALL'],
      [this.BTN_LIGHTSABER, 'LIGHTSABER'],
      [this.BTN_RANGED, 'RANGED'],
      [this.BTN_MELEE, 'MELEE'],
      [this.BTN_ARMOR, 'ARMOR'],
    ];
    for(const [btn, filter] of filters){
      if(!btn) continue;
      this.setFilterEnabled(btn, true);
      const picked = this.filterCategory === filter;
      btn.selected = picked;
      // The picked filter's text is yellow; the rest keep the layout colour.
      const base = (this.filterBaseColors.get(btn) || btn.defaultColor?.clone?.());
      if(base && !this.filterBaseColors.has(btn)) this.filterBaseColors.set(btn, base);
      const c = picked ? FILTER_COLOR_YELLOW : base;
      if(!c) continue;
      btn.defaultColor?.setRGB?.(c.r, c.g, c.b);
      btn.setTextColor?.(c.r, c.g, c.b);
    }
  }

  setFilterEnabled(btn: GUIButton, enabled: boolean) {
    if(!btn) return;
    btn.disableSelection = !enabled;
  }

  populateItemList() {
    const category = this.filterCategory === 'ALL'
      ? UpgradeCategory.NONE
      : keyToCategory(this.filterCategory);
    this.selectedItem = undefined;
    this.LB_DESCRIPTION?.setItem?.(null);
    this.sources = collectUpgradableItems(category);
    this.LB_UPGRADELIST?.setItems?.(this.sources.map(s => s.item));

    // Upgrade Items is only unavailable with nothing listed; otherwise the first entry is active.
    this.BTN_UPGRADEITEMS.disableSelection = !this.sources.length;
    if(this.sources.length){
      this.LB_UPGRADELIST?.setSelectedIndex?.(0);
      if(!this.selectedItem) this.onItemEntered(this.sources[0].item);
    }
  }

  /** The item's property description, or the no-description text. */
  onItemEntered(item: Item) {
    if(!item) return;
    this.selectedItem = item;
    const text = item.getPropertyDescription?.() || tlk(TLK_NO_DESCRIPTION);
    this.LB_DESCRIPTION?.setItem?.(text);
  }

  /** Kept for callers that pick an entry directly. */
  onItemSelected(item: Item) {
    this.onItemEntered(item);
  }

  /**
   * After the upgrade screen closes: a forced item closes the whole
   * workbench, otherwise the list is rebuilt.
   */
  onUpgradeFinished(_item?: Item) {
    if(!this.manager.activeMenus.includes(this)) return;
    if(this.forcedItem){
      this.close();
      return;
    }
    this.populateItemList();
  }

  /** Where the item sits now: on a party member (equipped) or in the inventory. */
  findSource(item: Item): UpgradeItemSource {
    return collectUpgradableItems(UpgradeCategory.NONE).find(s => s.item === item)
      || { item, equipped: false };
  }

  openSelectedItem() {
    if(!this.selectedItem) return;
    const source = this.sources.find(s => s.item === this.selectedItem) || this.findSource(this.selectedItem);
    const category = getUpgradableType(this.selectedItem);
    GameState.MenuManager.MenuUpgrade.openWithItem(source, category);
  }

  open(args?: {
    forcedItem?: Item;
    skillCharacter?: any;
    disableItemCreation?: boolean;
    disableUpgrade?: boolean;
    createItemString?: string;
  }) {
    releaseStoredCompanions();
    this.filterCategory = 'ALL';
    this.forcedItem = args?.forcedItem;
    this.skillCharacter = args?.skillCharacter;
    this.disableItemCreation = !!args?.disableItemCreation;
    this.disableUpgrade = !!args?.disableUpgrade;
    this.createItemString = args?.createItemString || '';

    if(this.disableUpgrade && this.disableItemCreation){
      return;
    }

    if(this.disableUpgrade){
      // Creation-only workshop: the create screen opens on its own and its button closes the workbench.
      GameState.MenuManager.MenuComponent?.open({
        character: this.skillCharacter,
        createItemString: this.createItemString,
        closesWorkbench: true,
      });
      return;
    }

    if(this.forcedItem){
      const category = getUpgradableType(this.forcedItem);
      if(category === UpgradeCategory.NONE){
        super.open();
        return;
      }
      this.manager.Add(this);
      this.show();
      GameState.MenuManager.MenuUpgrade.openWithItem(this.findSource(this.forcedItem), category);
      return;
    }

    super.open();
  }

  show() {
    // Use GameMenu.show directly; skip K1 category-button defaults.
    GameMenu.prototype.show.call(this);

    if(this.BTN_CREATEITEMS){
      this.BTN_CREATEITEMS.disableSelection = this.disableItemCreation;
      if(this.disableItemCreation){
        this.BTN_CREATEITEMS.hide?.();
      }else{
        this.BTN_CREATEITEMS.show?.();
      }
    }

    // The last picked filter stays while the workbench is open; opening it starts on ALL.
    this.updateFilterButtons();
    this.populateItemList();
  }

}
