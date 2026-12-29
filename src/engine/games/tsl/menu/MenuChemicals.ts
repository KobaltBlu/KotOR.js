import { isMultiplayerGuest, sendOrder } from "@engine/multiplayer/multiplayerRole";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import { TERMINAL_MESSAGE_COLOR } from "@engine/games/tsl/messageColors";
import { GameMenu } from "@engine/gui";
import type { GUILabel, GUIListBox, GUIButton, GUIControl } from "@engine/gui";
import { GUIInventoryItem } from "@engine/gui/proto-item/GUIInventoryItem";
import { GameState } from "@engine/runtime/GameState";
import { CRAFT_FILTER, CRAFT_FILTER_PICKED, CRAFT_SKILL_TOO_LOW } from "@engine/games/tsl/craftColors";
import { InventoryManager } from "@engine/managers/InventoryManager";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import {
  CHEMICAL_CREATE_GROUPS,
  SKILL_TREAT_INJURY,
  craftBreakdownConfirmLimit,
  craftBreakdownValue,
  craftCreateConfirmLimit,
  chemicalCreateCost,
  chemicalRecipeVisible,
  readChemicalCreateRows,
  treatInjuryDiscountFactor,
  type CraftRecipeRow,
} from "@engine/games/tslCrafting";

/** "Chemical Cost" / "Create New Items" / "Create Item" / "View Breakdown Items" */
const TLK_BUY_COST = 0xbd32;
const TLK_BUY_TITLE = 0x1b3d6;
const TLK_BUY_ACCEPT = 0xbcfb;
const TLK_BUY_EXAMINE = 0xbcf5;
/** "Chemical Value" / "Breakdown Inventory Items" / "Breakdown Item" / "View Createable Items" */
const TLK_SELL_COST = 0x1c2e8;
const TLK_SELL_TITLE = 0x1c2e1;
const TLK_SELL_ACCEPT = 0x1c2e2;
const TLK_SELL_EXAMINE = 0xbcf7;
/** "Skill Required to Create: " */
const TLK_SKILL_REQUIRED = 0x1c2e5;
/** Picked a recipe the skill rank can't make yet. */
const TLK_SKILL_TOO_LOW = 0x1c644;
/** Not enough chemicals for the recipe. */
const TLK_NOT_ENOUGH_CHEMICALS = 0x1c64a;
/** "This item requires more than <CUSTOM0> chemicals to make. ..." */
const TLK_CREATE_CONFIRM = 0x1e4d2;
/** "This item is worth more than <CUSTOM0> chemicals. ..." */
const TLK_BREAKDOWN_CONFIRM = 0x1e4d4;
/** "Infinite" */
const TLK_INFINITE = 0xa3df;


interface ChemicalShopChoice {
  recipe: CraftRecipeRow;
  item: Item;
  /** The skill rank reaches the recipe's skill level. */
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

/**
 * MenuChemicals — the TSL lab station (`chemical_p` / chemicalcreate.2da).
 *
 * Two views share the screen, toggled by BTN_Examine:
 * - create: the recipes of the picked group (Health/Stimulants/Grenades/Mines),
 *   bought with chemicals at the item's sell value;
 * - breakdown: inventory items that are chemicalcreate recipes, broken down for
 *   their sell value scaled by the Treat Injury factor.
 *
 * @file MenuChemicals.ts
 */
export class MenuChemicals extends GameMenu {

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
  declare BTN_Cancel: GUIButton;
  declare BTN_Examine: GUIButton;
  declare LBL_TITLE: GUILabel;
  declare LBL_TITLE2: GUILabel;
  declare BTN_CREATE_HEALTH: GUIButton;
  declare BTN_CREATE_STIMS: GUIButton;
  declare BTN_CREATE_GRENADES: GUIButton;
  declare BTN_CREATE_MINES: GUIButton;
  declare LBL_RELATEDSKILL: GUILabel;
  declare LBL_BAR3: GUILabel;

  skillCharacter: Creature | undefined;
  createGroup: number = CHEMICAL_CREATE_GROUPS.HEALTH;
  /** true = create view (recipe list); false = breakdown view (inventory). */
  buyView: boolean = true;
  shopChoices: ChemicalShopChoice[] = [];
  invItems: Item[] = [];
  selectedShop: ChemicalShopChoice | undefined;
  selectedInv: Item | undefined;
  /** Treat Injury rank / 20, at most 1. */
  skillFactor: number = 0;
  relatedSkillColor: { r: number; g: number; b: number } | undefined;

  constructor(){
    super();
    this.gui_resref = 'chemical_p';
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
        this.LB_SHOPITEMS.onSelected = (node: any) => this.onShopEntered(node as ChemicalShopChoice);
        this.LB_SHOPITEMS.onActivated = () => this.onAccept();
      }
      if(this.LB_INVITEMS){
        this.LB_INVITEMS.onSelected = (node: any) => this.onInvEntered(node as Item);
        this.LB_INVITEMS.onActivated = () => this.onAccept();
      }

      for(const [btn, group] of this.filterButtons()){
        btn?.addEventListener('click', (e) => {
          e.stopPropagation();
          this.onCreateFilter(group);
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

  filterButtons(): [GUIButton, number][] {
    return [
      [this.BTN_CREATE_HEALTH, CHEMICAL_CREATE_GROUPS.HEALTH],
      [this.BTN_CREATE_STIMS, CHEMICAL_CREATE_GROUPS.STIMS],
      [this.BTN_CREATE_MINES, CHEMICAL_CREATE_GROUPS.MINES],
      [this.BTN_CREATE_GRENADES, CHEMICAL_CREATE_GROUPS.GRENADES],
    ];
  }

  open(args?: { character?: Creature }) {
    this.skillCharacter = args?.character
      || GameState.PartyManager?.party?.[0]
      || GameState.PartyManager?.Player;
    this.skillFactor = treatInjuryDiscountFactor((this.skillCharacter?.getSkillRank?.(SKILL_TREAT_INJURY) ?? 0) | 0);
    this.createGroup = CHEMICAL_CREATE_GROUPS.HEALTH;
    this.buyView = true;
    super.open();
  }

  show() {
    super.show();
    this.updateChemicalCount();
    if(this.buyView) this.showBuyView();
    else this.showSellView();
  }

  /** The character being played: recipes and limits go by their skills and level. */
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

  /** The item's chemical sell value: max(1, cost >> 1). */
  getSellValue(item: Item | undefined): number {
    return chemicalCreateCost(item?.getGoldPieceValue?.() ?? 0);
  }

  /* ---------- views ---------- */

  /** Create view: recipe list, group filters, skill line and its description. */
  showBuyView() {
    this.buyView = true;
    this.setControlVisible(this.LB_INVITEMS, false);
    this.setControlVisible(this.LB_DESCRIPTIONINV, false);
    this.setControlVisible(this.LB_SHOPITEMS, true);
    this.setControlVisible(this.LB_DESCRIPTION, true);
    this.setControlVisible(this.LBL_RELATEDSKILL, true);
    this.setControlVisible(this.LBL_BAR2, true);
    this.setControlVisible(this.LBL_BAR3, true);
    for(const [btn] of this.filterButtons()) this.setControlVisible(btn, true);
    this.setStrRef(this.LBL_COST, TLK_BUY_COST);
    this.setStrRef(this.LBL_TITLE, TLK_BUY_TITLE);
    this.setStrRef(this.BTN_Accept, TLK_BUY_ACCEPT);
    this.setStrRef(this.BTN_Examine, TLK_BUY_EXAMINE);
    this.updateFilterButtons();
    this.populateShop();
  }

  /** Breakdown view: the inventory list and its description only. */
  showSellView() {
    this.buyView = false;
    this.setControlVisible(this.LB_SHOPITEMS, false);
    this.setControlVisible(this.LB_DESCRIPTION, false);
    this.setControlVisible(this.LBL_RELATEDSKILL, false);
    this.setControlVisible(this.LBL_BAR2, false);
    this.setControlVisible(this.LBL_BAR3, false);
    for(const [btn] of this.filterButtons()) this.setControlVisible(btn, false);
    this.setControlVisible(this.LB_INVITEMS, true);
    this.setControlVisible(this.LB_DESCRIPTIONINV, true);
    this.setStrRef(this.LBL_COST, TLK_SELL_COST);
    this.setStrRef(this.LBL_TITLE, TLK_SELL_TITLE);
    this.setStrRef(this.BTN_Accept, TLK_SELL_ACCEPT);
    this.setStrRef(this.BTN_Examine, TLK_SELL_EXAMINE);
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

  /* ---------- create view ---------- */

  /** Left and right step through the create filters, wrapping round. */
  private stepFilter(by: number) {
    const buttons = this.filterButtons();
    const at = buttons.findIndex(([, group]) => group === this.createGroup);
    this.onCreateFilter(buttons[(at + by + buttons.length) % buttons.length][1]);
  }

  triggerControllerDLeftPress() {
    this.stepFilter(-1);
  }

  triggerControllerDRightPress() {
    this.stepFilter(1);
  }

  /** Filters only answer in the create view. */
  onCreateFilter(group: number) {
    if(!this.buyView) return;
    this.createGroup = group;
    this.updateFilterButtons();
    this.populateShop();
  }

  updateFilterButtons() {
    for(const [btn, group] of this.filterButtons()){
      if(!btn) continue;
      const picked = this.createGroup === group;
      btn.selected = picked;
      const c = picked ? CRAFT_FILTER_PICKED : CRAFT_FILTER;
      btn.defaultColor?.setRGB?.(c.r, c.g, c.b);
      btn.setTextColor?.(c.r, c.g, c.b);
    }
  }

  getChemicalRows(): any[] {
    const table = GameState.TwoDAManager?.datatables?.get('chemicalcreate')
      || GameState.TwoDAManager?.datatables?.get('ChemicalCreate');
    if(!table) return [];
    const rows: any[] = [];
    const count = table.RowCount ?? Object.keys(table.rows).length;
    for(let i = 0; i < count; i++) rows.push(table.rows[i]);
    return rows;
  }

  /**
   * The recipes of the picked group whose skill level is at most the base
   * skill's rank + 8. Recipes above the rank itself are listed greyed.
   */
  populateShop() {
    this.shopChoices = [];
    this.selectedShop = undefined;
    const ModuleItemClass = GameState.Module?.Area?.Item;
    const recipes = ModuleItemClass ? readChemicalCreateRows(this.getChemicalRows()) : [];
    const getSkillRank = (skill: number) => this.getSkillRank(skill);

    for(const recipe of recipes){
      if(!chemicalRecipeVisible(recipe, this.createGroup, getSkillRank)) continue;
      let item: Item | undefined;
      try{
        item = ModuleItemClass.FromResRef?.(recipe.label);
      }catch(_e){
        item = undefined;
      }
      if(!item) continue;
      item.initProperties?.();
      const usable = getSkillRank(recipe.baseSkill) >= recipe.skillLevel;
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

  /** Hover: cost, skill line, stock on the party and the recipe description. */
  onShopEntered(choice: ChemicalShopChoice) {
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
      `${tlk(TLK_SKILL_REQUIRED)}\n${skillName} (${recipe.skillLevel})\n${description}`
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

  /** Inventory items whose tag is a chemicalcreate recipe outside group 5 with a cost, by store panel order. */
  populateInventory() {
    this.selectedInv = undefined;
    const labels = new Map<string, number>();
    for(const recipe of readChemicalCreateRows(this.getChemicalRows())){
      const key = recipe.label.toLowerCase();
      if(!labels.has(key)) labels.set(key, recipe.group);
    }
    const inv = (InventoryManager.getNonQuestInventory?.() || []) as Item[];
    const listed = inv.filter((item) => {
      const group = labels.get((item.getTag?.() || '').toLowerCase());
      if(group === undefined || group === 5) return false;
      return (item.getGoldPieceValue?.() ?? 0) !== 0;
    });
    // Stable: same sort value keeps inventory order.
    this.invItems = listed
      .map((item, index) => ({ item, index }))
      .sort((a, b) =>
        ((a.item.baseItem?.storePanelSort ?? 0) - (b.item.baseItem?.storePanelSort ?? 0)) || (a.index - b.index))
      .map((e) => e.item);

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

  updateChemicalCount() {
    this.LBL_CREDITS_VALUE?.setText?.(String(GameState.PartyManager.ChemicalCount | 0));
  }

  /* ---------- accept ---------- */

  /** Accept acts on the current view's selected entry. */
  onAccept() {
    if(this.buyView) this.tryCreate(this.selectedShop);
    else this.tryBreakdown(this.selectedInv);
  }

  tryCreate(choice: ChemicalShopChoice | undefined) {
    if(!choice) return;
    const confirm = GameState.MenuManager.InGameConfirm;
    if(!choice.usable){
      confirm?.setMessageColors?.(TERMINAL_MESSAGE_COLOR);
      confirm?.fromStringRef?.(TLK_SKILL_TOO_LOW);
      return;
    }
    const cost = this.getSellValue(choice.item);
    if(cost > (GameState.PartyManager.ChemicalCount | 0)){
      confirm?.setMessageColors?.(TERMINAL_MESSAGE_COLOR);
      confirm?.fromStringRef?.(TLK_NOT_ENOUGH_CHEMICALS);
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

  createItem(choice: ChemicalShopChoice) {
    if(isMultiplayerGuest()){
      sendOrder(makeOrder(OrderKind.Craft, { value: choice.recipe.rowIndex, extra: 0 }));
      return;
    }
    this.playGuiSound('gui_invadd');
    const cost = this.getSellValue(choice.item);
    GameState.PartyManager.ChemicalCount = (GameState.PartyManager.ChemicalCount | 0) - cost;
    let grant: Item | undefined;
    try{
      grant = GameState.Module?.Area?.Item?.FromResRef?.(choice.recipe.label);
    }catch(_e){
      grant = undefined;
    }
    if(grant) InventoryManager.addItem(grant);
    this.updateChemicalCount();
    // The selection stays on the recipe; its stock line follows the new copy.
    this.onShopEntered(choice);
  }

  tryBreakdown(item: Item | undefined) {
    if(!item) return;
    const limit = craftBreakdownConfirmLimit(this.getCharacterLevel());
    if(this.getSellValue(item) * this.skillFactor > limit){
      const message = tlk(TLK_BREAKDOWN_CONFIRM).replace(/<CUSTOM0>/g, String(limit));
      GameState.MenuManager.InGameConfirm?.setMessageColors?.(TERMINAL_MESSAGE_COLOR);
      GameState.MenuManager.InGameConfirm?.showConfirmString?.(message, () => this.breakdownItem(item));
      return;
    }
    this.breakdownItem(item);
  }

  /** One unit is broken down; the list is rebuilt keeping the selected row. */
  breakdownItem(item: Item) {
    if(isMultiplayerGuest()){
      sendOrder(makeOrder(OrderKind.Breakdown, { item: item.id, extra: 0 }));
      return;
    }
    this.playGuiSound('gui_invdrop');
    const refund = craftBreakdownValue(this.getSellValue(item), this.skillFactor);
    GameState.PartyManager.ChemicalCount = (GameState.PartyManager.ChemicalCount | 0) + refund;
    const index = Math.max(0, this.invItems.indexOf(item));
    InventoryManager.removeItem(item, 1);
    this.populateInventory();
    if(this.invItems.length){
      const keep = Math.min(index, this.invItems.length - 1);
      this.LB_INVITEMS?.setSelectedIndex?.(keep);
      this.onInvEntered(this.invItems[keep]);
    }
    this.updateChemicalCount();
  }
}
