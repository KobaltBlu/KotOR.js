import { releaseStoredCompanions } from "@engine/games/companionGear";
import { Color } from "@math";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIButton, GUILabel } from "@engine/gui";
import type { Item } from "@engine/module/Item";
import { K1_TEXT_PALETTE, rgbArgs, type GUIRGB } from "@engine/gui/guiTextPalette";
import {
  UpgradeCategory,
  categoryToKey,
  getCategoryAvailability,
  getUpgradableType,
  type UpgradeCategoryKey,
} from "@engine/games/itemUpgrade";

const WHITE: GUIRGB = { r: 1, g: 1, b: 1 };
const DISABLED_TEXT: GUIRGB = { r: 0, g: 0.33, b: 0.49 };
const DISABLED_BORDER: GUIRGB = { r: 0.35, g: 0.35, b: 0.35 };

/**
 * MenuUpgradeSelect class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuUpgradeSelect.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuUpgradeSelect extends GameMenu {

  BTN_RANGED: GUIButton;
  LBL_RANGED: GUILabel;
  BTN_LIGHTSABER: GUIButton;
  LBL_LSABER: GUILabel;
  BTN_MELEE: GUIButton;
  LBL_MELEE: GUILabel;
  BTN_ARMOR: GUIButton;
  LBL_ARMOR: GUILabel;
  LBL_TITLE: GUILabel;
  BTN_UPGRADEITEMS: GUIButton;
  BTN_BACK: GUIButton;

  selected: UpgradeCategoryKey = 'NONE';
  btnNormalColor: Color;
  btnSelectedColor: Color;
  forcedItem: Item;
  disableItemCreation: boolean = false;
  disableUpgrade: boolean = false;
  createItemString: string = '';
  skillCharacter: any;

  constructor(){
    super();
    this.gui_resref = 'upgradesel';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.btnSelectedColor = this.BTN_LIGHTSABER.border.color.clone();
      this.btnNormalColor = this.BTN_MELEE.border.color.clone();
      // A category opens its item list; hovering one makes it the target of
      // Upgrade Items.
      const categories: [GUIButton, UpgradeCategoryKey][] = [
        [this.BTN_LIGHTSABER, 'LIGHTSABER'],
        [this.BTN_RANGED, 'RANGED'],
        [this.BTN_MELEE, 'MELEE'],
        [this.BTN_ARMOR, 'ARMOR'],
      ];
      for(const [btn, type] of categories){
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.select(type);
          this.openCategory(type);
        });
        btn.addEventListener('hover', () => this.select(type));
      }
      this.BTN_UPGRADEITEMS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openCategory(this.selected);
      });
      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_BACK;
      this._button_a = this.BTN_UPGRADEITEMS;
      resolve();
    });
  }

  /** Categories the party has something for. */
  private available = new Set<UpgradeCategoryKey>();

  /** Light a category up. Upgrade Items opens it, unless there is nothing in it. */
  select(type: UpgradeCategoryKey) {
    this.selected = this.available.has(type) ? type : 'NONE';
    this.BTN_RANGED.selected = type == 'RANGED';
    this.BTN_LIGHTSABER.selected = type == 'LIGHTSABER';
    this.BTN_MELEE.selected = type == 'MELEE';
    this.BTN_ARMOR.selected = type == 'ARMOR';
    this.BTN_RANGED.hover = (this.BTN_RANGED.selected);
    this.BTN_MELEE.hover = (this.BTN_MELEE.selected);
    this.BTN_LIGHTSABER.hover = (this.BTN_LIGHTSABER.selected);
    this.BTN_ARMOR.hover = (this.BTN_ARMOR.selected);
    this.BTN_LIGHTSABER.border.color.copy( type == 'LIGHTSABER' ? this.btnSelectedColor : this.btnNormalColor);
    this.BTN_MELEE.border.color.copy( type == 'MELEE' ? this.btnSelectedColor : this.btnNormalColor);
    this.BTN_RANGED.border.color.copy( type == 'RANGED' ? this.btnSelectedColor : this.btnNormalColor);
    this.BTN_ARMOR.border.color.copy( type == 'ARMOR' ? this.btnSelectedColor : this.btnNormalColor);

    const usable = this.selected !== 'NONE';
    this.BTN_UPGRADEITEMS.setTextColor(...rgbArgs(usable ? K1_TEXT_PALETTE.standard : DISABLED_TEXT));
    this.BTN_UPGRADEITEMS.setBorderColor(...rgbArgs(usable ? WHITE : DISABLED_BORDER));
  }

  /** Open the item list for an available category. */
  openCategory(type: UpgradeCategoryKey) {
    if(type === 'NONE') return;
    if(!this.available.has(type)) return;
    GameState.MenuManager.MenuUpgradeItems.itemType = type;
    GameState.MenuManager.MenuUpgradeItems.forcedItem = undefined;
    GameState.MenuManager.MenuUpgradeItems.open();
  }

  buttonForCategory(type: UpgradeCategoryKey): GUIButton {
    switch(type){
      case 'RANGED': return this.BTN_RANGED;
      case 'LIGHTSABER': return this.BTN_LIGHTSABER;
      case 'MELEE': return this.BTN_MELEE;
      case 'ARMOR': return this.BTN_ARMOR;
      default: return undefined;
    }
  }

  openForcedItem(item: Item) {
    this.forcedItem = item;
    const category = getUpgradableType(item);
    if(category === UpgradeCategory.NONE){
      this.open();
      return;
    }
    GameState.MenuManager.MenuUpgradeItems.itemType = categoryToKey(category);
    GameState.MenuManager.MenuUpgradeItems.forcedItem = item;
    this.manager.Add(this);
    this.show();
    GameState.MenuManager.MenuUpgradeItems.open();
  }

  open(args?: {
    forcedItem?: Item;
    skillCharacter?: any;
    disableItemCreation?: boolean;
    disableUpgrade?: boolean;
    createItemString?: string;
  }) {
    releaseStoredCompanions();
    this.forcedItem = args?.forcedItem;
    this.skillCharacter = args?.skillCharacter;
    this.disableItemCreation = !!args?.disableItemCreation;
    this.disableUpgrade = !!args?.disableUpgrade;
    this.createItemString = args?.createItemString || '';

    if(this.disableUpgrade && this.disableItemCreation){
      return;
    }

    if(this.forcedItem && !this.disableUpgrade){
      this.openForcedItem(this.forcedItem);
      return;
    }

    super.open();
  }

  show() {
    super.show();
    const availability = getCategoryAvailability();
    this.setCategoryEnabled('LIGHTSABER', availability[UpgradeCategory.LIGHTSABER]);
    this.setCategoryEnabled('RANGED', availability[UpgradeCategory.RANGED]);
    this.setCategoryEnabled('MELEE', availability[UpgradeCategory.MELEE]);
    this.setCategoryEnabled('ARMOR', availability[UpgradeCategory.ARMOR]);

    this.select('LIGHTSABER');
  }

  /** An empty category loses its picture and its text dims, but it can still be pointed at. */
  setCategoryEnabled(type: UpgradeCategoryKey, enabled: boolean) {
    if(enabled) this.available.add(type);
    else this.available.delete(type);
    this.buttonForCategory(type)?.setTextColor(...rgbArgs(enabled ? K1_TEXT_PALETTE.standard : DISABLED_TEXT));
    const picture = this.pictureForCategory(type);
    if(enabled) picture?.show();
    else picture?.hide();
  }

  private pictureForCategory(type: UpgradeCategoryKey): GUILabel | undefined {
    switch(type){
      case 'RANGED': return this.LBL_RANGED;
      case 'LIGHTSABER': return this.LBL_LSABER;
      case 'MELEE': return this.LBL_MELEE;
      case 'ARMOR': return this.LBL_ARMOR;
      default: return undefined;
    }
  }

  close() {
    this.forcedItem = undefined;
    super.close();
  }

}
