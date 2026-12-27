import { labelChangeButtons } from "@engine/games/characterMenu";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import { Item } from "@engine/module/Item";
import { GUIInventoryItem } from "@engine/gui/proto-item/GUIInventoryItem";
import { GameState } from "@engine/runtime/GameState";
import {
  clearInventoryItemNewFlag,
  collectInventoryListNodes,
  cycleK1InventoryFilter,
  formatInventoryTitle,
  formatQuestItemsButtonText,
  getCurrentInventoryFilter,
  getK1InventoryFilter,
  setCurrentInventoryFilter,
  type InventoryListNode,
  unwrapInventoryListNode,
} from "@engine/games/inventoryMenu";
import type { GUIRGB } from "@engine/gui/guiTextPalette";
import { TLK_ITEM_USE_COMBAT_ROUND } from "@engine/module/Item";

const USE_BUTTON_GREY: GUIRGB = { r: 0.5, g: 0.5, b: 0.5 };

/** Tutorial window shown when the inventory opens. */
const TUTORIAL_INVENTORY = 20;

/**
 * MenuInventory class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuInventory.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuInventory extends GameMenu {

  LB_ITEMS: GUIListBox;
  LBL_INV: GUILabel;
  LBL_CREDITS_VALUE: GUILabel;
  LBL_CREDITS: GUILabel;
  LB_DESCRIPTION: GUIListBox;
  LBL_BGPORT: GUILabel;
  LBL_BGSTATS: GUILabel;
  LBL_PORT: GUILabel;
  LBL_VIT: GUILabel;
  LBL_DEF: GUILabel;
  BTN_QUESTITEMS: GUIButton;
  BTN_CHANGE1: GUIButton;
  BTN_CHANGE2: GUIButton;
  BTN_USEITEM: GUIButton;
  BTN_EXIT: GUIButton;

  selected: InventoryListNode | undefined;
  /** The item just used, so the list keeps it selected after refreshing. */
  protected activatingItem: Item | undefined;
  protected activatedScroll: number = 0;
  protected activatedIndex: number = -1;
  /** True for TSL inventory_p (no portrait / party-change chrome). */
  protected isK2Inventory: boolean = false;

  constructor(){
    super();
    this.gui_resref = 'inventory';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(this.LB_DESCRIPTION) this.LB_DESCRIPTION.scrollSound = false;
    if(skipInit) return;
    this.childMenu = this.manager.MenuTop;
    return new Promise<void>((resolve, reject) => {
      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_EXIT;
      this._button_a = this.BTN_USEITEM;

      this.LB_ITEMS.setProtoBuilder(GUIInventoryItem);
      // leaves GFF PADDING (inventory.gui LB_ITEMS = 0); do not force 5.
      this.LB_ITEMS.onSelected = (item: InventoryListNode) => {
        this.selected = item;
        this.UpdateSelected();
      }
      this.LB_ITEMS.onActivated = () => this.useSelectedItem();

      this.LB_ITEMS.offset.x = 0;

      labelChangeButtons(this);
      this.BTN_CHANGE1?.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.PartyManager.party.length > 0){
          GameState.PartyManager.SwitchLeaderAtIndex(1);
          this.populateItemListBox();
        }
      });
      this.BTN_CHANGE2?.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.PartyManager.party.length > 1){
          GameState.PartyManager.SwitchLeaderAtIndex(2);
          this.populateItemListBox();
        }
      });

      this.BTN_USEITEM?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.useSelectedItem();
      });

      // The filter button (X) steps through KotOR's six filters.
      this.BTN_QUESTITEMS?.addEventListener('click', (e) => {
        e.stopPropagation();
        cycleK1InventoryFilter();
        this.updateFilterLabels();
        this.populateItemListBox();
      });

      GameState.PartyManager.AddEventListener('change', () => {
        if(!this.isVisible()) return;
        this.updateCharacterStats();
        this.updatePartyMemberButtons();
        this.populateItemListBox();
      });
      resolve();
    });
  }

  protected getActiveCreature(){
    return GameState.PartyManager.party[0];
  }

  protected updateFilterLabels(){
    // K1 only understands filters 0–5; clamp if returning from a K2 category.
    const filter = getK1InventoryFilter(getCurrentInventoryFilter());
    if(filter !== getCurrentInventoryFilter()){
      setCurrentInventoryFilter(filter);
    }
    this.LBL_INV?.setText(formatInventoryTitle(filter));
    this.BTN_QUESTITEMS?.setText(formatQuestItemsButtonText(filter));
  }

  /** Equipped items, then the bag, through the current filter. */
  populateItemListBox(preserveSelection: boolean = false){
    const pc = this.getActiveCreature();
    if(!pc){
      this.LB_ITEMS.setItems([]);
      this.selected = undefined;
      this.UpdateSelected();
      return;
    }

    const filter = getCurrentInventoryFilter();
    const nodes = collectInventoryListNodes(pc, filter, this.isK2Inventory);

    // Back to the top, unless an item was just used: the list then stays where it was.
    const used = preserveSelection && !!this.activatingItem;
    const selectIndex = used ? Math.max(0, Math.min(this.activatedIndex, nodes.length - 1)) : 0;
    const scroll = used ? Math.max(0, Math.min(this.activatedScroll, nodes.length - 1)) : 0;

    this.LB_ITEMS.setItems(nodes, {
      selectIndex: nodes.length ? selectIndex : -1,
    });

    if(nodes.length){
      this.LB_ITEMS.scroll = scroll;
      this.LB_ITEMS.updateList?.();
    }

    if(!nodes.length){
      this.selected = undefined;
      this.LB_DESCRIPTION?.setItem('');
      this.updateUseButton();
    }else{
      const selectedCtrl = this.LB_ITEMS.children[selectIndex];
      this.selected = (selectedCtrl?.node ?? nodes[selectIndex]) as InventoryListNode;
      this.UpdateSelected();
    }

    this.activatingItem = undefined;
    this.LBL_CREDITS_VALUE?.setText(String(GameState.PartyManager.Gold));
  }

  /** @deprecated use populateItemListBox — kept for subclasses that call filterInventory. */
  filterInventory(){
    this.populateItemListBox();
  }

  canUseSelectedItem(): boolean {
    if(!this.selected) return false;
    return (this.selected.inventoryCanUse | 0) === 1;
  }

  useSelectedItem(){
    const pc = this.getActiveCreature();
    const item = unwrapInventoryListNode(this.selected);
    if(!pc || !item) return;

    if(!this.canUseSelectedItem()){
      // Why it can't be used (can't equip, not usable, already at full health…).
      const strRef = this.selected.inventoryDenyStrRef | 0;
      if(strRef){
        GameState.MenuManager.InGameConfirm.fromStringRef(strRef);
      }
      return;
    }

    // In combat each character uses one item a round.
    if(pc.isHostileCombatEngaged?.() && (pc.instantItemCooldownMs || 0) > 0){
      GameState.MenuManager.InGameConfirm.fromStringRef(TLK_ITEM_USE_COMBAT_ROUND);
      return;
    }

    // Use it at once, keep the panel open and refresh the list.
    this.activatingItem = item;
    this.activatedScroll = this.LB_ITEMS.scroll | 0;
    this.activatedIndex = this.LB_ITEMS.listItems?.indexOf(this.selected) ?? -1;

    GameState.ActionMenuManager.SetPC(pc);
    GameState.ActionMenuManager.useInventoryItem(item, pc);

    this.populateItemListBox(true);
    this.updateCharacterStats();
  }

  UpdateSelected(){
    const item = unwrapInventoryListNode(this.selected);
    if(item instanceof Item){
      this.LB_DESCRIPTION?.setItem(item.getPropertyDescription());
      // Seen while open; the new flag clears when the inventory closes.
      if(item.newItem) this.seenNewItems.add(item);
    }else{
      this.LB_DESCRIPTION?.setItem('');
    }
    this.updateUseButton();
  }

  private useButtonColor: GUIRGB | undefined;
  private waitingToUse = false;

  update(delta: number = 0){
    super.update(delta);
    if(this.isItemCoolingDown() !== this.waitingToUse) this.updateUseButton();
  }

  /** The leader used an item in combat a moment ago. */
  protected isItemCoolingDown(): boolean {
    return (this.getActiveCreature()?.instantItemCooldownMs || 0) > 0;
  }

  /** Greyed for an item that can't be used, or not yet, but still pressed to hear why. */
  protected updateUseButton(){
    const button = this.BTN_USEITEM;
    if(!button) return;
    button.disableSelection = !this.selected;
    if(!this.useButtonColor){
      const { r, g, b } = button.defaultColor;
      this.useButtonColor = { r, g, b };
    }
    this.waitingToUse = this.isItemCoolingDown();
    const { r, g, b } = this.canUseSelectedItem() && !this.waitingToUse ? this.useButtonColor : USE_BUTTON_GREY;
    button.defaultColor.setRGB(r, g, b);
    if(!button.hover) button.setTextColor(r, g, b);
  }

  updateCharacterStats(){
    if(this.isK2Inventory) return;
    const currentPC = this.getActiveCreature();
    if (!currentPC) {
      return;
    }
    this.LBL_VIT?.setText(currentPC.getHP() + '/' + currentPC.getMaxHP());
    this.LBL_DEF?.setText(currentPC.getDisplayedAC());
    if(this.LBL_PORT && this.LBL_PORT.getFillTextureName() != currentPC.getPortraitResRef()){
      this.LBL_PORT.setFillTextureName(currentPC.getPortraitResRef());
    }
    this.LBL_CREDITS_VALUE?.setText(String(GameState.PartyManager.Gold));
  }

  updatePartyMemberButtons(){
    if(this.isK2Inventory) return;
    this.BTN_CHANGE1?.hide();
    this.BTN_CHANGE2?.hide();
    for (let i = 0; i < GameState.PartyManager.party.length; i++) {
      if (i == 0) { continue; }

      const btn_change = this.getControlByName('BTN_CHANGE' + i);
      if(!btn_change){ continue; }

      const partyMember = GameState.PartyManager.party[i];
      if(!partyMember){ continue; }

      const portraitResRef = partyMember.getPortraitResRef();
      btn_change.show();
      if (btn_change.getFillTextureName() != portraitResRef) {
        btn_change.setFillTextureName(portraitResRef);
      }
    }
  }

  /** New items hovered this visit; their flag clears when the panel closes. */
  seenNewItems = new Set<Item>();

  hide() {
    super.hide();
    for(const item of this.seenNewItems) clearInventoryItemNewFlag(item);
    this.seenNewItems.clear();
    this.selected = undefined;
    this.LB_ITEMS?.setItems([]);
  }

  show() {
    super.show();
    this.manager.MenuTop.LBLH_INV.onHoverIn();
    this.selectedControl = this.LB_ITEMS;
    this.updateFilterLabels();
    this.populateItemListBox();
    this.updateCharacterStats();
    this.updatePartyMemberButtons();
    GameState.TutorialManager?.showWindow?.(TUTORIAL_INVENTORY);
  }

  triggerControllerBumperLPress() {
    this.manager.MenuTop.BTN_EQU.click();
  }

  triggerControllerBumperRPress() {
    this.manager.MenuTop.BTN_CHAR.click();
  }
  
}
