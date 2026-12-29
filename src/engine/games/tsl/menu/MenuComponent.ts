import { isMultiplayerGuest, sendOrder } from "@engine/multiplayer/multiplayerRole";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import { TERMINAL_MESSAGE_COLOR } from "@engine/games/tsl/messageColors";
import { GameMenu } from "@engine/gui";
import type { GUILabel, GUIListBox, GUIButton, GUIControl } from "@engine/gui";
import { GUIInventoryItem } from "@engine/gui/proto-item/GUIInventoryItem";
import { GameState } from "@engine/runtime/GameState";
import { CRAFT_FILTER, CRAFT_FILTER_PICKED, CRAFT_SKILL_TOO_LOW } from "@engine/games/tsl/craftColors";
import { InventoryManager } from "@engine/managers/InventoryManager";
import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { TwoDAObject } from "@core/resource/TwoDAObject";
import { isLeaderUsableItem } from "@engine/menu/actionMenuUsable";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import {
  COMPONENT_CREATE_GROUPS,
  SKILL_REPAIR,
  componentPieceValue,
  craftBreakdownConfirmLimit,
  craftBreakdownValue,
  craftCreateConfirmLimit,
  craftSkillFactor,
  itemCreateAlignBucket,
  itemCreateRecipeVisible,
  readItemCreateRows,
  type CraftRecipeRow,
} from "@engine/games/tslCrafting";

/** "Component Cost" / "Create New Items" / "Create Item" / "View Breakdown Items" */
const TLK_BUY_COST = 0xbcf8;
const TLK_BUY_TITLE = 0x1b3d6;
const TLK_BUY_ACCEPT = 0xbcfb;
const TLK_BUY_EXAMINE = 0xbcf5;
/** "Component Value" / "Breakdown Inventory Items" / "Breakdown Item" / "View Createable Items" */
const TLK_SELL_COST = 0x1c2e3;
const TLK_SELL_TITLE = 0x1c2e1;
const TLK_SELL_ACCEPT = 0x1c2e2;
const TLK_SELL_EXAMINE = 0xbcf7;
/** "Back" / "Close" */
const TLK_BACK = 0xdb;
const TLK_CLOSE = 0x62e;
/** "Skill Required to Create: " */
const TLK_SKILL_REQUIRED = 0x1c2e5;
/** "Your skill is too low to create this item." */
const TLK_SKILL_TOO_LOW = 0x1c644;
/** "You do not have enough components to build this item." */
const TLK_NOT_ENOUGH_COMPONENTS = 0x1c649;
/** "This item requires more than <CUSTOM0> components to make. ..." */
const TLK_CREATE_CONFIRM = 0x1e4d1;
/** "This item is worth more than <CUSTOM0> components. ..." */
const TLK_BREAKDOWN_CONFIRM = 0x1e4d3;
/** "This item has upgrades in it. ..." */
const TLK_HAS_UPGRADES = 0x1e4d7;
/** "Infinite" */
const TLK_INFINITE = 0xa3df;

/** Breakdown never lists chemicalcreate recipes; with an override table it checks this one instead. */
const OVERRIDE_CHEMICAL_TABLE = 'tutchemcreate';

const ITEM_TYPE_DATAPAD = 0x18;
const EQUIP_WEAPON_SLOTS = 0x30;
const EQUIP_ARMOR_SLOTS = 0x78b;


export const BREAK_FILTERS = { ALL: 0, WEAPONS: 1, ARMOR: 2, USEABLE: 3, MISC: 4 } as const;

interface ComponentShopChoice {
  recipe: CraftRecipeRow;
  item: Item;
  /** The skill rank reaches the recipe's skill. */
  usable: boolean;
  /** Drawn greyed by the list entry. */
  __unusable: boolean;
  getName: () => string;
  getIcon: () => string;
  getStackSize: () => number;
}

function tlk(strRef: number): string {
  return GameState.TLKManager?.GetStringById?.(strRef)?.Value || '';
}

function tableRows(table: TwoDAObject | undefined): any[] {
  if(!table) return [];
  const rows: any[] = [];
  const count = table.RowCount ?? Object.keys(table.rows).length;
  for(let i = 0; i < count; i++) rows.push(table.rows[i]);
  return rows;
}

/**
 * MenuComponent — the TSL workbench's create screen (`component_p` / itemcreate.2da).
 *
 * Two views share the screen, toggled by BTN_Examine:
 * - create: the recipes of the picked group (Armor/Ranged/Melee/Lightsaber/Other),
 *   built with components at max(1, cost / 20);
 * - breakdown: inventory items (no plot items, no chemicalcreate recipes) under
 *   the picked breakdown filter, broken down for that value scaled by Repair.
 *
 * A workbench can name its own recipe table in place of itemcreate.
 *
 * @file MenuComponent.ts
 */
export class MenuComponent extends GameMenu {

  declare LBL_BAR2: GUILabel;
  declare LB_DESCRIPTIONINV: GUIListBox;
  declare LBL_BAR1: GUILabel;
  declare LB_DESCRIPTION: GUIListBox;
  declare LB_SHOPITEMS: GUIListBox;
  declare LB_INVITEMS: GUIListBox;
  declare LBL_CREDITS_VALUE: GUILabel;
  declare LBL_CREDITS: GUILabel;
  declare LBL_COST_VALUE: GUILabel;
  declare LBL_COST: GUILabel;
  declare LBL_STOCK: GUILabel;
  declare LBL_STOCK_VALUE: GUILabel;
  declare BTN_Accept: GUIButton;
  declare BTN_Examine: GUIButton;
  declare BTN_CREATE_RANGED: GUIButton;
  declare BTN_CREATE_MELEE: GUIButton;
  declare BTN_CREATE_ARMOR: GUIButton;
  declare BTN_CREATE_LIGHTSABER: GUIButton;
  declare BTN_CREATE_MISC: GUIButton;
  declare LBL_TITLE: GUILabel;
  declare LBL_RELATEDSKILL: GUILabel;
  declare BTN_BREAK_ALL: GUIButton;
  declare BTN_BREAK_WEAPONS: GUIButton;
  declare BTN_BREAK_ARMOR: GUIButton;
  declare BTN_BREAK_USEABLE: GUIButton;
  declare BTN_BREAK_MISC: GUIButton;
  declare LBL_TITLE2: GUILabel;
  declare BTN_Cancel: GUIButton;
  declare LBL_BAR3: GUILabel;

  /** Whose Repair sets what a broken down item gives. Recipes and warnings go by the leader. */
  skillCharacter: Creature | undefined;
  createGroup: number = COMPONENT_CREATE_GROUPS.MISC;
  breakFilter: number = BREAK_FILTERS.ALL;
  /** true = create view (recipe list); false = breakdown view (inventory). */
  buyView: boolean = true;
  shopChoices: ComponentShopChoice[] = [];
  invItems: Item[] = [];
  selectedShop: ComponentShopChoice | undefined;
  selectedInv: Item | undefined;
  /** Repair rank / 20, at most 1. */
  skillFactor: number = 0;
  /** Recipe table named by the workbench in place of itemcreate. */
  override2DA: string = '';
  overrideTables = new Map<string, TwoDAObject | null>();
  /** Opened straight from a create-only workbench: the button reads Close. */
  closesWorkbench: boolean = false;
  relatedSkillColor: { r: number; g: number; b: number } | undefined;

  constructor(){
    super();
    this.gui_resref = 'component_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.LB_SHOPITEMS?.setProtoBuilder?.(GUIInventoryItem);
      this.LB_INVITEMS?.setProtoBuilder?.(GUIInventoryItem);

      if(this.LB_SHOPITEMS){
        this.LB_SHOPITEMS.onSelected = (node: any) => this.onShopEntered(node as ComponentShopChoice);
        this.LB_SHOPITEMS.onActivated = () => this.onAccept();
      }
      if(this.LB_INVITEMS){
        this.LB_INVITEMS.onSelected = (node: any) => this.onInvEntered(node as Item);
        this.LB_INVITEMS.onActivated = () => this.onAccept();
      }

      for(const [btn, group] of this.createFilterButtons()){
        btn?.addEventListener('click', (e) => {
          e.stopPropagation();
          this.onCreateFilter(group);
        });
      }
      for(const [btn, filter] of this.breakFilterButtons()){
        btn?.addEventListener('click', (e) => {
          e.stopPropagation();
          this.onBreakFilter(filter);
        });
      }

      this.BTN_Examine?.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.buyView) this.showSellView();
        else this.showBuyView();
      });
      this.BTN_Accept?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onAccept();
      });
      this.BTN_Cancel?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_Cancel;
      this._button_a = this.BTN_Accept;
      this._button_x = this.BTN_Examine;
      resolve();
    });
  }

  createFilterButtons(): [GUIButton, number][] {
    return [
      [this.BTN_CREATE_ARMOR, COMPONENT_CREATE_GROUPS.ARMOR],
      [this.BTN_CREATE_RANGED, COMPONENT_CREATE_GROUPS.RANGED],
      [this.BTN_CREATE_MELEE, COMPONENT_CREATE_GROUPS.MELEE],
      [this.BTN_CREATE_LIGHTSABER, COMPONENT_CREATE_GROUPS.LIGHTSABER],
      [this.BTN_CREATE_MISC, COMPONENT_CREATE_GROUPS.MISC],
    ];
  }

  breakFilterButtons(): [GUIButton, number][] {
    return [
      [this.BTN_BREAK_ALL, BREAK_FILTERS.ALL],
      [this.BTN_BREAK_WEAPONS, BREAK_FILTERS.WEAPONS],
      [this.BTN_BREAK_ARMOR, BREAK_FILTERS.ARMOR],
      [this.BTN_BREAK_USEABLE, BREAK_FILTERS.USEABLE],
      [this.BTN_BREAK_MISC, BREAK_FILTERS.MISC],
    ];
  }

  open(args?: {
    character?: Creature;
    /** Recipe 2DA to use in place of itemcreate. */
    createItemString?: string;
    closesWorkbench?: boolean;
  }) {
    this.skillCharacter = args?.character
      || GameState.PartyManager?.party?.[0]
      || GameState.PartyManager?.Player;
    this.override2DA = (args?.createItemString || '').trim().toLowerCase();
    this.closesWorkbench = !!args?.closesWorkbench;
    this.skillFactor = craftSkillFactor((this.skillCharacter?.getSkillRank?.(SKILL_REPAIR) ?? 0) | 0);
    this.createGroup = COMPONENT_CREATE_GROUPS.MISC;
    this.breakFilter = BREAK_FILTERS.ALL;
    this.buyView = true;
    super.open();
    if(this.override2DA) this.loadOverrideTables();
  }

  show() {
    super.show();
    this.setStrRef(this.BTN_Cancel, this.closesWorkbench ? TLK_CLOSE : TLK_BACK);
    this.updateComponentCount();
    this.updateCreateFilterButtons();
    this.updateBreakFilterButtons();
    if(this.buyView) this.showBuyView();
    else this.showSellView();
  }

  close() {
    super.close();
    const workbench = GameState.MenuManager.MenuUpgradeSelect;
    if(this.closesWorkbench && workbench && this.manager?.activeMenus?.includes(workbench)) workbench.close();
    this.closesWorkbench = false;
  }

  /** The character being played. */
  private leader(): Creature | undefined {
    return GameState.PartyManager?.party?.[0] || GameState.PartyManager?.Player;
  }

  getSkillRank(skill: number): number {
    return (this.leader()?.getSkillRank?.(skill) ?? 0) | 0;
  }

  getCharacterLevel(): number | undefined {
    const level = this.leader()?.getTotalClassLevel?.();
    return typeof level === 'number' ? level : undefined;
  }

  getSkillName(skill: number): string {
    const row = GameState.TwoDAManager?.datatables?.get('skills')?.rows?.[skill];
    const strRef = parseInt(row?.name, 10);
    return Number.isFinite(strRef) ? tlk(strRef) : String(row?.label ?? '');
  }

  /** Components an item is worth: max(1, cost / 20). */
  getSellValue(item: Item | undefined): number {
    return componentPieceValue(item?.getGoldPieceValue?.() ?? 0);
  }

  /* ---------- recipe tables ---------- */

  getTable(name: string): TwoDAObject | undefined {
    const tables = GameState.TwoDAManager?.datatables;
    return tables?.get(name) || this.overrideTables.get(name) || undefined;
  }

  /** Override tables outside the key files load on first use, then the lists refresh. */
  async loadOverrideTables() {
    const names = [this.override2DA, OVERRIDE_CHEMICAL_TABLE];
    let loaded = false;
    for(const name of names){
      if(GameState.TwoDAManager?.datatables?.has(name) || this.overrideTables.has(name)) continue;
      try{
        const data = await ResourceLoader.loadResource(ResourceTypes['2da'], name);
        this.overrideTables.set(name, data ? new TwoDAObject(data) : null);
      }catch(_e){
        this.overrideTables.set(name, null);
      }
      loaded = true;
    }
    if(loaded && this.manager?.activeMenus?.includes(this)){
      if(this.buyView) this.populateShop();
      else this.populateInventory();
    }
  }

  getRecipes(): CraftRecipeRow[] {
    return readItemCreateRows(tableRows(this.getTable(this.override2DA || 'itemcreate')));
  }

  /** Tags breakdown never offers: chemicalcreate recipes (tutchemcreate with an override table). */
  getChemicalTags(): Set<string> {
    const table = this.getTable(this.override2DA ? OVERRIDE_CHEMICAL_TABLE : 'chemicalcreate');
    const tags = new Set<string>();
    for(const row of tableRows(table)){
      const label = String(row?.label ?? '').trim().toLowerCase();
      if(label && label !== '****') tags.add(label);
    }
    return tags;
  }

  /* ---------- views ---------- */

  /** Create view: recipe list, create filters, skill line and its description. */
  showBuyView() {
    this.buyView = true;
    this.setControlVisible(this.LB_INVITEMS, false);
    this.setControlVisible(this.LB_DESCRIPTIONINV, false);
    this.setControlVisible(this.LB_SHOPITEMS, true);
    this.setControlVisible(this.LB_DESCRIPTION, true);
    this.setControlVisible(this.LBL_RELATEDSKILL, true);
    this.setControlVisible(this.LBL_BAR2, true);
    this.setControlVisible(this.LBL_BAR3, true);
    for(const [btn] of this.createFilterButtons()) this.setControlVisible(btn, true);
    for(const [btn] of this.breakFilterButtons()) this.setControlVisible(btn, false);
    this.LBL_RELATEDSKILL?.setText?.('');
    this.setStrRef(this.LBL_TITLE, TLK_BUY_TITLE);
    this.setStrRef(this.BTN_Accept, TLK_BUY_ACCEPT);
    this.setStrRef(this.BTN_Examine, TLK_BUY_EXAMINE);
    this.setStrRef(this.LBL_COST, TLK_BUY_COST);
    this.populateShop();
  }

  /** Breakdown view: the inventory list, breakdown filters and its description. */
  showSellView() {
    this.buyView = false;
    this.setControlVisible(this.LB_SHOPITEMS, false);
    this.setControlVisible(this.LB_DESCRIPTION, false);
    this.setControlVisible(this.LBL_RELATEDSKILL, false);
    this.setControlVisible(this.LBL_BAR2, false);
    this.setControlVisible(this.LBL_BAR3, false);
    for(const [btn] of this.createFilterButtons()) this.setControlVisible(btn, false);
    for(const [btn] of this.breakFilterButtons()) this.setControlVisible(btn, true);
    this.setControlVisible(this.LB_INVITEMS, true);
    this.setControlVisible(this.LB_DESCRIPTIONINV, true);
    this.setStrRef(this.LBL_TITLE, TLK_SELL_TITLE);
    this.setStrRef(this.BTN_Accept, TLK_SELL_ACCEPT);
    this.setStrRef(this.BTN_Examine, TLK_SELL_EXAMINE);
    this.setStrRef(this.LBL_COST, TLK_SELL_COST);
    this.populateInventory();
  }

  setControlVisible(control: GUIControl | undefined, visible: boolean) {
    if(!control) return;
    if(visible) control.show?.();
    else control.hide?.();
  }

  setStrRef(control: GUIControl | undefined, strRef: number) {
    if(!control) return;
    if(control.text) control.text.strref = strRef;
    control.setText?.(tlk(strRef));
  }

  paintFilters(buttons: [GUIButton, number][], picked: number) {
    for(const [btn, value] of buttons){
      if(!btn) continue;
      const isPicked = value === picked;
      btn.selected = isPicked;
      const c = isPicked ? CRAFT_FILTER_PICKED : CRAFT_FILTER;
      btn.defaultColor?.setRGB?.(c.r, c.g, c.b);
      btn.setTextColor?.(c.r, c.g, c.b);
    }
  }

  updateCreateFilterButtons() {
    this.paintFilters(this.createFilterButtons(), this.createGroup);
  }

  updateBreakFilterButtons() {
    this.paintFilters(this.breakFilterButtons(), this.breakFilter);
  }

  /* ---------- create view ---------- */

  /** Left and right step through the filters on show, wrapping round. */
  private stepFilter(by: number) {
    const buttons = this.buyView ? this.createFilterButtons() : this.breakFilterButtons();
    const picked = this.buyView ? this.createGroup : this.breakFilter;
    const at = buttons.findIndex(([, filter]) => filter === picked);
    const next = buttons[(at + by + buttons.length) % buttons.length][1];
    if(this.buyView) this.onCreateFilter(next);
    else this.onBreakFilter(next);
  }

  triggerControllerDLeftPress() {
    this.stepFilter(-1);
  }

  triggerControllerDRightPress() {
    this.stepFilter(1);
  }

  /** Create filters only answer in the create view. */
  onCreateFilter(group: number) {
    if(!this.buyView) return;
    this.createGroup = group;
    this.updateCreateFilterButtons();
    this.populateShop();
  }

  /**
   * The picked group's recipes: skill at most the base skill's rank + 8,
   * level and alignment when the row asks for them. Recipes above the rank
   * itself are listed greyed.
   */
  populateShop() {
    this.shopChoices = [];
    this.selectedShop = undefined;
    const ModuleItemClass = GameState.Module?.Area?.Item;
    const recipes = ModuleItemClass ? this.getRecipes() : [];
    const getSkillRank = (skill: number) => this.getSkillRank(skill);
    const level = this.getCharacterLevel() ?? 1;
    const leader = this.leader() as any;
    const goodEvil = leader?.getGoodEvil?.() ?? leader?.goodEvil ?? 50;
    const alignBucket = itemCreateAlignBucket(goodEvil);

    for(const recipe of recipes){
      if(!itemCreateRecipeVisible(recipe, this.createGroup, getSkillRank, level, alignBucket)) continue;
      let item: Item | undefined;
      try{
        item = ModuleItemClass.FromResRef?.(recipe.label);
      }catch(_e){
        item = undefined;
      }
      if(!item) continue;
      item.initProperties?.();
      const usable = getSkillRank(recipe.baseSkill) >= (recipe.skill ?? recipe.skillLevel);
      this.shopChoices.push({
        recipe,
        item,
        usable,
        __unusable: !usable,
        getName: () => item.getName?.() || recipe.label,
        getIcon: () => item.getIcon?.() || '',
        getStackSize: () => 1,
      });
    }

    this.LB_SHOPITEMS?.setItems?.(this.shopChoices);
    if(this.shopChoices.length){
      this.LB_SHOPITEMS?.setSelectedIndex?.(0);
      if(!this.selectedShop) this.onShopEntered(this.shopChoices[0]);
    }else{
      this.clearEntryInfo();
    }
  }

  /** Hover: cost, skill line, party stock and the recipe description. */
  onShopEntered(choice: ComponentShopChoice) {
    if(!choice) return;
    this.selectedShop = choice;
    const { recipe, item } = choice;
    this.LBL_COST_VALUE?.setText?.(String(this.getSellValue(item)));

    const skillName = this.getSkillName(recipe.baseSkill);
    if(this.LBL_RELATEDSKILL){
      if(!this.relatedSkillColor){
        const c = this.LBL_RELATEDSKILL.defaultColor;
        this.relatedSkillColor = c ? { r: c.r, g: c.g, b: c.b } : { r: 1, g: 1, b: 1 };
      }
      this.LBL_RELATEDSKILL.setText?.(`${skillName} (${this.getSkillRank(recipe.baseSkill)})`);
      const c = choice.usable ? this.relatedSkillColor : CRAFT_SKILL_TOO_LOW;
      this.LBL_RELATEDSKILL.setTextColor?.(c.r, c.g, c.b);
    }

    this.LBL_STOCK_VALUE?.setText?.(String(this.countOnParty(item)));

    const description = item.getPropertyDescription?.() || '';
    this.LB_DESCRIPTION?.setItem?.(
      `${tlk(TLK_SKILL_REQUIRED)}\n${skillName} (${recipe.skill ?? recipe.skillLevel})\n${description}`
    );
  }

  /** Copies in the inventory plus those the first three party members have equipped. */
  countOnParty(item: Item): number {
    const tag = (item.getTag?.() || '').toLowerCase();
    if(!tag) return 0;
    const matches = (i: Item | undefined) => !!i && (i.getTag?.() || '').toLowerCase() === tag;
    let count = 0;
    for(const inv of InventoryManager.getInventory?.() || []){
      if(matches(inv)) count += Math.max(1, inv.getStackSize?.() | 0);
    }
    const party = GameState.PartyManager?.party || [];
    for(let p = 0; p < 3 && p < party.length; p++){
      const equipment = party[p]?.equipment as Record<string, Item | undefined> | undefined;
      if(!equipment) continue;
      for(const equipped of Object.values(equipment)){
        if(matches(equipped)) count += 1;
      }
    }
    return count;
  }

  /* ---------- breakdown view ---------- */

  /** Breakdown filters only answer in the breakdown view. */
  onBreakFilter(filter: number) {
    if(this.buyView) return;
    this.breakFilter = filter;
    this.updateBreakFilterButtons();
    this.populateInventory();
  }

  isUseable(item: Item): boolean {
    const leader = GameState.PartyManager?.party?.[0] || this.skillCharacter;
    if(!leader) return false;
    return isLeaderUsableItem(leader, item, false, 0xff);
  }

  /** Breakdown filter, plus every listed item must have a cost. */
  matchesBreakFilter(item: Item): boolean {
    const slots = item.baseItem?.equipableSlots | 0;
    let match = false;
    switch(this.breakFilter){
      case BREAK_FILTERS.ALL: match = true; break;
      case BREAK_FILTERS.WEAPONS: match = (slots & EQUIP_WEAPON_SLOTS) !== 0; break;
      case BREAK_FILTERS.ARMOR: match = (slots & EQUIP_ARMOR_SLOTS) !== 0; break;
      case BREAK_FILTERS.USEABLE: match = this.isUseable(item); break;
      case BREAK_FILTERS.MISC:
        match = (item.baseItem?.itemType ?? -1) !== ITEM_TYPE_DATAPAD && slots === 0 && !this.isUseable(item);
        break;
      default: match = false;
    }
    return match && (item.getGoldPieceValue?.() ?? 0) !== 0;
  }

  /** Inventory order: no plot items, no chemicalcreate recipes, under the breakdown filter. */
  populateInventory() {
    this.selectedInv = undefined;
    const chemicalTags = this.getChemicalTags();
    const inv = (InventoryManager.getNonQuestInventory?.() || []) as Item[];
    this.invItems = inv.filter((item) =>
      !chemicalTags.has((item.getTag?.() || '').toLowerCase()) && this.matchesBreakFilter(item));

    this.LB_INVITEMS?.setItems?.(this.invItems);
    if(this.invItems.length){
      this.LB_INVITEMS?.setSelectedIndex?.(0);
      if(!this.selectedInv) this.onInvEntered(this.invItems[0]);
    }else{
      this.clearEntryInfo();
    }
  }

  /** Hover: breakdown value, stack size and the property description. */
  onInvEntered(item: Item) {
    if(!item) return;
    this.selectedInv = item;
    this.LBL_COST_VALUE?.setText?.(String(craftBreakdownValue(this.getSellValue(item), this.skillFactor)));
    if(item.infinite){
      this.LBL_STOCK_VALUE?.setText?.(tlk(TLK_INFINITE));
    }else{
      this.LBL_STOCK_VALUE?.setText?.(String(item.getStackSize?.() | 0));
    }
    this.LB_DESCRIPTIONINV?.setItem?.(item.getPropertyDescription?.() || '');
  }

  clearEntryInfo() {
    this.LBL_COST_VALUE?.setText?.('');
    this.LBL_STOCK_VALUE?.setText?.('');
    if(this.buyView) this.LB_DESCRIPTION?.setItem?.('');
    else this.LB_DESCRIPTIONINV?.setItem?.('');
  }

  updateComponentCount() {
    this.LBL_CREDITS_VALUE?.setText?.(String(GameState.PartyManager.ComponentCount | 0));
  }

  /* ---------- accept ---------- */

  /** Accept acts on the current view's selected entry. */
  onAccept() {
    if(this.buyView) this.tryCreate(this.selectedShop);
    else this.tryBreakdown(this.selectedInv);
  }

  tryCreate(choice: ComponentShopChoice | undefined) {
    if(!choice) return;
    const confirm = GameState.MenuManager.InGameConfirm;
    if(!choice.usable){
      confirm?.setMessageColors?.(TERMINAL_MESSAGE_COLOR);
      confirm?.fromStringRef?.(TLK_SKILL_TOO_LOW);
      return;
    }
    const cost = this.getSellValue(choice.item);
    if(cost > (GameState.PartyManager.ComponentCount | 0)){
      confirm?.setMessageColors?.(TERMINAL_MESSAGE_COLOR);
      confirm?.fromStringRef?.(TLK_NOT_ENOUGH_COMPONENTS);
      return;
    }
    const limit = craftCreateConfirmLimit(this.getCharacterLevel());
    if(cost > limit){
      const message = tlk(TLK_CREATE_CONFIRM).replace(/<CUSTOM0>/g, String(limit));
      confirm?.setMessageColors?.(TERMINAL_MESSAGE_COLOR);
      confirm?.showConfirmString?.(message, () => this.createItem(choice));
      return;
    }
    this.createItem(choice);
  }

  createItem(choice: ComponentShopChoice) {
    if(isMultiplayerGuest()){
      sendOrder(makeOrder(OrderKind.Craft, { value: choice.recipe.rowIndex, extra: 1 }));
      return;
    }
    this.playGuiSound('gui_invadd');
    const cost = this.getSellValue(choice.item);
    GameState.PartyManager.ComponentCount = (GameState.PartyManager.ComponentCount | 0) - cost;
    let grant: Item | undefined;
    try{
      grant = GameState.Module?.Area?.Item?.FromResRef?.(choice.recipe.label);
    }catch(_e){
      grant = undefined;
    }
    if(grant) InventoryManager.addItem(grant);
    this.updateComponentCount();
    // The selection stays on the recipe; its stock line follows the new copy.
    this.onShopEntered(choice);
  }

  hasUpgrades(item: Item): boolean {
    for(let i = 0; i < 6; i++){
      if((item.getUpgradeSlot?.(i) ?? -1) >= 0) return true;
    }
    return false;
  }

  tryBreakdown(item: Item | undefined) {
    if(!item) return;
    const confirm = GameState.MenuManager.InGameConfirm;
    if(this.hasUpgrades(item)){
      confirm?.setMessageColors?.(TERMINAL_MESSAGE_COLOR);
      confirm?.fromStringRef?.(TLK_HAS_UPGRADES);
      return;
    }
    const limit = craftBreakdownConfirmLimit(this.getCharacterLevel());
    if(this.getSellValue(item) * this.skillFactor > limit){
      const message = tlk(TLK_BREAKDOWN_CONFIRM).replace(/<CUSTOM0>/g, String(limit));
      confirm?.setMessageColors?.(TERMINAL_MESSAGE_COLOR);
      confirm?.showConfirmString?.(message, () => this.breakdownItem(item));
      return;
    }
    this.breakdownItem(item);
  }

  /** One unit is broken down; the list is rebuilt keeping the selected row. */
  breakdownItem(item: Item) {
    if(isMultiplayerGuest()){
      sendOrder(makeOrder(OrderKind.Breakdown, { item: item.id, extra: 1 }));
      return;
    }
    this.playGuiSound('gui_invdrop');
    const refund = craftBreakdownValue(this.getSellValue(item), this.skillFactor);
    GameState.PartyManager.ComponentCount = (GameState.PartyManager.ComponentCount | 0) + refund;
    const index = Math.max(0, this.invItems.indexOf(item));
    InventoryManager.removeItem(item, 1);
    this.populateInventory();
    if(this.invItems.length){
      const keep = Math.min(index, this.invItems.length - 1);
      this.LB_INVITEMS?.setSelectedIndex?.(keep);
      this.onInvEntered(this.invItems[keep]);
    }
    this.updateComponentCount();
  }
}
