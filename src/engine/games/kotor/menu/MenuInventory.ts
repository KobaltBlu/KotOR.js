import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import { Item } from "@engine/module/Item";
import type { GFFObject } from "@core/resource/GFFObject";
import { addGiveButtons, GIVE_BUTTONS, GIVE_ROW, giveChoices } from "@engine/games/giveButtons";
import { giveCreditsTo, giveTo, otherPlayers } from "@engine/multiplayer/multiplayerRole";
import { GUIItemEquipped } from "@engine/gui/proto-item/GUIItemEquipped";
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
import { TLK_ITEM_USE_COMBAT_ROUND } from "@engine/module/Item";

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
  BTN_GIVE1?: GUIButton;
  BTN_GIVE2?: GUIButton;
  BTN_GIVE3?: GUIButton;
  BTN_GIVE4?: GUIButton;

  selected: InventoryListNode | undefined;
  /** The item just used, so the list keeps it selected after refreshing. */
  protected activatingItem: Item | undefined;
  protected activatedScroll: number = 0;
  protected activatedIndex: number = -1;
  /** True for TSL inventory_p (no portrait / party-change chrome). */
  protected isK2Inventory: boolean = false;
  private descriptionHeight = 0;

  constructor(){
    super();
    this.gui_resref = 'inventory';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  protected onMenuGFFLoaded(gff: GFFObject): void {
    addGiveButtons(gff, 'BTN_QUESTITEMS', { left: 337, top: 346, width: 219, height: 26 });
  }

  protected giveButtons(): GUIButton[] {
    return GIVE_BUTTONS.map((tag) => this[tag]).filter((button): button is GUIButton => !!button);
  }

  protected wireGiveButtons(): void {
    this.descriptionHeight = this.LB_DESCRIPTION?.extent.height ?? 0;
    this.giveButtons().forEach((button, i) => {
      button.hide();
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        this.give(i);
      });
    });
  }

  /** In multiplayer, buttons to hand things to the others; alone the screen is as it always was. */
  protected updateGiveButtons(): void {
    const choices = giveChoices();
    this.giveButtons().forEach((button, i) => {
      if(choices[i]){
        button.setText(choices[i].text);
        button.show();
      }else button.hide();
    });
    this._button_y = choices[0] ? this.BTN_GIVE1 : undefined;
    this.makeRoomForGiving(choices.length);
  }

  /** The buttons stand at the foot of the description. */
  protected makeRoomForGiving(buttons: number): void {
    const list = this.LB_DESCRIPTION;
    const height = this.descriptionHeight - buttons * GIVE_ROW;
    if(!list || list.extent.height === height) return;
    list.extent.height = list.height = height;
    list.resizeControl();
    list.calculatePosition();
  }

  /** Story items belong to everyone, and what is worn has to come off first. */
  protected canGiveSelectedItem(): boolean {
    const item = unwrapInventoryListNode(this.selected);
    return !!item && !item.plot && !(this.selected instanceof GUIItemEquipped);
  }

  protected give(button: number): void {
    const choice = giveChoices()[button];
    if(!choice) return;
    if(choice.isCredits){
      if(GameState.PartyManager.Gold > 0) this.askCredits(choice.player);
      return;
    }
    const item = unwrapInventoryListNode(this.selected);
    if(item && this.canGiveSelectedItem()) this.giveSome(choice.player, item);
  }

  /** Asks how many when there are several. */
  private giveSome(player: number, item: Item): void {
    if(item.getStackSize() <= 1){
      giveTo(player, item);
      return;
    }
    void this.manager.askAmount({
      title: item.getName(),
      have: 'You have',
      most: () => item.getStackSize(),
      first: 1,
      confirm: 'Give',
      onPicked: (count) => giveTo(player, item, count),
    });
  }

  private askCredits(player: number): void {
    void this.manager.askAmount({
      title: `Credits to ${otherPlayers().find(({ id }) => id === player)?.name ?? ''}`,
      have: 'Your credits',
      most: () => GameState.PartyManager.Gold,
      first: 100,
      isCredits: true,
      confirm: 'Give',
      onPicked: (amount) => giveCreditsTo(player, amount),
    });
  }

  protected updateGiveStates(): void {
    const choices = giveChoices();
    this.giveButtons().forEach((button, i) => {
      button.disableSelection = choices[i]?.isCredits ? GameState.PartyManager.Gold <= 0 : !this.canGiveSelectedItem();
    });
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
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

      this.LB_ITEMS.offset.x = 0;
      this.wireGiveButtons();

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

    let selectIndex = 0;
    if(preserveSelection && this.activatingItem){
      const idx = nodes.findIndex((n) => unwrapInventoryListNode(n) === this.activatingItem);
      if(idx >= 0) selectIndex = idx;
      else if(this.activatedIndex >= 0){
        selectIndex = Math.min(this.activatedIndex, Math.max(0, nodes.length - 1));
      }
    }else if(this.selected){
      const selectedItem = unwrapInventoryListNode(this.selected);
      const idx = nodes.findIndex((n) => unwrapInventoryListNode(n) === selectedItem);
      if(idx >= 0) selectIndex = idx;
    }

    const savedScroll = preserveSelection ? this.activatedScroll : this.LB_ITEMS.scroll;

    this.LB_ITEMS.setItems(nodes, {
      selectIndex: nodes.length ? selectIndex : -1,
    });

    if(nodes.length && typeof savedScroll === 'number'){
      this.LB_ITEMS.scroll = savedScroll;
      this.LB_ITEMS.updateList?.();
    }

    if(!nodes.length){
      this.selected = undefined;
      this.LB_DESCRIPTION?.setItem('');
      if(this.BTN_USEITEM){
        this.BTN_USEITEM.disableSelection = true;
      }
      this.updateGiveStates();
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

    // In combat each character uses one item a round.
    if(pc.isHostileCombatEngaged?.() && (pc.instantItemCooldownMs || 0) > 0){
      GameState.MenuManager.InGameConfirm.fromStringRef(TLK_ITEM_USE_COMBAT_ROUND);
      return;
    }

    if(!this.canUseSelectedItem()){
      // Why it can't be used (can't equip, not usable, already at full health…).
      const strRef = this.selected.inventoryDenyStrRef | 0;
      if(strRef){
        GameState.MenuManager.InGameConfirm.fromStringRef(strRef);
      }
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
    if(this.BTN_USEITEM){
      this.BTN_USEITEM.disableSelection = !this.canUseSelectedItem();
    }
    this.updateGiveStates();
  }

  updateCharacterStats(){
    if(this.isK2Inventory) return;
    const currentPC = this.getActiveCreature();
    if (!currentPC) {
      return;
    }
    this.LBL_VIT?.setText(currentPC.getHP() + '/' + currentPC.getMaxHP());
    this.LBL_DEF?.setText(currentPC.getAC());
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
  }

  show() {
    super.show();
    this.manager.MenuTop.LBLH_INV.onHoverIn();
    this.selectedControl = this.LB_ITEMS;
    this.updateFilterLabels();
    this.updateGiveButtons();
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
