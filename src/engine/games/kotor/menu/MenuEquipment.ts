import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton, GUIControl } from "@engine/gui";
import { GUIItemEquipped } from "@engine/gui/proto-item/GUIItemEquipped";
import { GUIInventoryItem } from "@engine/gui/proto-item/GUIInventoryItem";
import { GUIItemNone } from "@engine/gui/proto-item/GUIItemNone";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { Item } from "@engine/module/Item";
import { findInBag, isSameItem } from "@engine/items/itemStacking";
import type { Creature } from "@engine/module/creature/Creature";
import {
  equipStandardColor,
  EQUIP_COLOR_GREEN,
  STR_BACK,
  STR_CANCEL,
  STR_ARMOR_IN_COMBAT,
  STR_CANT_EQUIP,
  STR_EQUIP_RESTRICTED,
  STR_NOTHING_AVAILABLE,
  STR_OFFHAND_BLOCKED,
  STR_OFFHAND_LOCKED,
  STR_SELECT_TITLE,
  STR_WEAPON_CONFLICT,
  TUTORIAL_EQUIP_SLOT,
  formatAttackBonus,
  formatDamageRange,
  getEmptySlotIcon,
  getEquipScreenAttackBonus,
  getEquipScreenDamageRange,
  getItemEquipCanUse,
  getMainWeaponForOffHandSlot,
  getOffHandSlotForMain,
  getOffWeaponForMainHandSlot,
  getSlotNameStrRef,
  isLargeWeapon,
  isMainHandSlot,
  isOffHandSlot,
  isTwoHandedWeapon,
} from "@engine/games/equipmentMenu";
import { canCreatureEquipItem } from "@engine/menu/actionMenuUsable";
import { labelChangeButtons } from "@engine/games/characterMenu";
import { rgbArgs } from "@engine/gui/guiTextPalette";
import { FeedbackOption } from "@engine/enums/engine/FeedbackOption";
import { CrewSwitcher } from "@engine/games/crewSwitcher";

export type EquipListNode = Item | GUIItemEquipped | GUIItemNone;

type EquipCanUseNode = EquipListNode & { equipCanUse?: number };

/**
 * MenuEquipment class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuEquipment.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuEquipment extends GameMenu {

  LBL_CANTEQUIP: GUILabel;
  LBL_ATTACK_INFO: GUILabel;
  LBL_TOHITR: GUILabel;
  LBL_PORT_BORD: GUILabel;
  LBL_PORTRAIT: GUILabel;
  LB_ITEMS: GUIListBox;
  LBL_DEF_INFO: GUILabel;
  BTN_INV_HEAD: GUIButton;
  LBL_INV_HEAD: GUILabel;
  BTN_INV_IMPLANT: GUIButton;
  LBL_INV_IMPLANT: GUILabel;
  BTN_INV_BODY: GUIButton;
  LBL_INV_BODY: GUILabel;
  BTN_INV_ARM_L: GUIButton;
  LBL_INV_ARM_L: GUILabel;
  BTN_INV_WEAP_L: GUIButton;
  LBL_INV_WEAP_L: GUILabel;
  BTN_INV_BELT: GUIButton;
  LBL_INV_BELT: GUILabel;
  BTN_INV_WEAP_R: GUIButton;
  LBL_INV_WEAP_R: GUILabel;
  BTN_INV_ARM_R: GUIButton;
  LBL_INV_ARM_R: GUILabel;
  BTN_INV_HANDS: GUIButton;
  LBL_INV_HANDS: GUILabel;
  LBL_ATKL: GUILabel;
  LBL_ATKR: GUILabel;
  LBL_TXTBAR: GUILabel;
  LBL_DEF: GUILabel;
  LBL_TITLE: GUILabel;
  LBL_VITALITY: GUILabel;
  LBL_DAMAGE: GUILabel;
  LBL_TOHITL: GUILabel;
  LBL_TOHIT: GUILabel;
  LBL_SLOTNAME: GUILabel;
  LBL_SELECTTITLE: GUILabel;
  BTN_BACK: GUIButton;
  BTN_EQUIP: GUIButton;
  LB_DESC: GUIListBox;
  BTN_CHANGE1: GUIButton;
  BTN_CHANGE2: GUIButton;

  defaultControl: GUIControl;
  slot: ModuleCreatureArmorSlot = null;
  /** The slot last pointed at or opened, whose name and items show outside selection mode. */
  activeSlot: ModuleCreatureArmorSlot = ModuleCreatureArmorSlot.ARMOR;
  equipmentSelectionActive: boolean = false;
  selectedItem: EquipListNode = undefined;

  /** Snapshot of the item in `slot` when selection mode began (previously_equipped). */
  previouslyEquipped: Item = undefined;
  /** Off-hand item removed when previewing a LARGE main-hand weapon. */
  previouslyEquippedOffHand: Item = undefined;
  /** Slot for previouslyEquippedOffHand (LEFTHAND / LEFTHAND2). */
  previouslyEquippedOffHandSlot: ModuleCreatureArmorSlot = null;
  /** Who the item is being chosen for. */
  protected choosingFor: Creature = undefined;
  /** True while a preview change is outstanding (revert on Back). */
  previewActive: boolean = false;
  /** Whose equipment is on show. */
  crew = new CrewSwitcher();
  /** Suppress recursive preview while rebuilding the list selection. */
  private _suppressPreview: boolean = false;

  constructor(){
    super();
    this.gui_resref = 'equip';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  protected getActiveCreature(): Creature {
    return this.crew.creature();
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    if(this.LB_DESC) this.LB_DESC.scrollSound = false;
    this.childMenu = this.manager.MenuTop;
    return new Promise<void>((resolve) => {
      this.defaultControl = this.BTN_INV_BODY;

      this.LB_DESC.hide();
      this.LBL_CANTEQUIP.hide();

      this.LBL_INV_IMPLANT.chrome.material.alphaTest = 0.5;
      this.LBL_INV_HEAD.chrome.material.alphaTest = 0.5;
      this.LBL_INV_HANDS.chrome.material.alphaTest = 0.5;
      this.LBL_INV_ARM_L.chrome.material.alphaTest = 0.5;
      this.LBL_INV_BODY.chrome.material.alphaTest = 0.5;
      this.LBL_INV_ARM_R.chrome.material.alphaTest = 0.5;
      this.LBL_INV_WEAP_L.chrome.material.alphaTest = 0.5;
      this.LBL_INV_BELT.chrome.material.alphaTest = 0.5;
      this.LBL_INV_WEAP_R.chrome.material.alphaTest = 0.5;

      this.BTN_BACK = this.getControlByName('BTN_BACK');
      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.equipmentSelectionActive){
          this.cancelEquipmentSelection();
        }else{
          this.close();
        }
      });
      this._button_b = this.BTN_BACK;

      this.bindSlotButton(this.BTN_INV_IMPLANT, ModuleCreatureArmorSlot.IMPLANT);
      this.bindSlotButton(this.BTN_INV_HEAD, ModuleCreatureArmorSlot.HEAD);
      this.bindSlotButton(this.BTN_INV_HANDS, ModuleCreatureArmorSlot.ARMS);
      this.bindSlotButton(this.BTN_INV_ARM_L, ModuleCreatureArmorSlot.LEFTARMBAND);
      this.bindSlotButton(this.BTN_INV_BODY, ModuleCreatureArmorSlot.ARMOR);
      this.bindSlotButton(this.BTN_INV_ARM_R, ModuleCreatureArmorSlot.RIGHTARMBAND);
      this.bindSlotButton(this.BTN_INV_WEAP_L, ModuleCreatureArmorSlot.LEFTHAND);
      this.bindSlotButton(this.BTN_INV_BELT, ModuleCreatureArmorSlot.BELT);
      this.bindSlotButton(this.BTN_INV_WEAP_R, ModuleCreatureArmorSlot.RIGHTHAND);

      this.BTN_EQUIP.addEventListener('click', (e) => {
        e.stopPropagation();
        this.commitEquipmentSelection();
      });

      this.LB_ITEMS.setProtoBuilder(GUIInventoryItem);
      // leaves GFF PADDING (equip.gui LB_ITEMS = 0); do not force 5.
      this.LB_ITEMS.onSelected = (item: EquipListNode) => {
        this.updateSelected(item);
      };
      this.LB_ITEMS.onActivated = () => this.commitEquipmentSelection();

      this.BTN_CHANGE1.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.crew.isActive()) return;
        if(GameState.PartyManager.party.length > 0){
          GameState.PartyManager.SwitchLeaderAtIndex(1);
        }
      });
      this.BTN_CHANGE2.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.crew.isActive()) return;
        if(GameState.PartyManager.party.length > 1){
          GameState.PartyManager.SwitchLeaderAtIndex(2);
        }
      });

      labelChangeButtons(this);

      this.crew.bind(this, () => this.showCrewMember());

      GameState.PartyManager.AddEventListener('change', () => {
        if(!this.isVisible()) return;
        this.updateCharacterStats();
      });
      resolve();
    });
  }

  /** Show the chosen crew member; what they wear trades with the party's items. */
  protected showCrewMember() {
    GameState.PartyManager.equippingCrew = this.crew.crewMember();
    this.updateCharacterStats();
  }

  /**
   * The change-character key: true when it is handled here, for the crew. It
   * does nothing while an item is being chosen.
   */
  nextCrewMember(): boolean {
    if(this.equipmentSelectionActive) return true;
    if(!this.crew.isActive()) return false;
    this.crew.next();
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    this.showCrewMember();
    return true;
  }

  protected bindSlotButton(btn: GUIButton, slot: ModuleCreatureArmorSlot) {
    btn.setPulsingAlpha(true, false, true);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onSelectSlot(slot);
    }).addEventListener('hover', () => {
      this.updateListHover(slot);
    });
  }

  /** Areas that restrict equipment (an enviro-suit) refuse any change. */
  protected refuseInRestrictedArea(): boolean {
    if(!this.getActiveCreature()?.area?.restrictMode) return false;
    GameState.MenuManager.InGameConfirm.fromStringRef(STR_EQUIP_RESTRICTED);
    return true;
  }

  /** Enter item-selection mode for a slot. */
  onSelectSlot(slot: ModuleCreatureArmorSlot) {
    const currentPC = this.getActiveCreature();
    if(!currentPC) return;
    if(this.refuseInRestrictedArea()) return;

    if(slot === ModuleCreatureArmorSlot.ARMOR && currentPC.isHostileCombatEngaged?.()){
      GameState.MenuManager.InGameConfirm.fromStringRef(STR_ARMOR_IN_COMBAT);
      return;
    }

    // The second weapon set opens anyway, with every off-hand item listed as a clash.
    if(slot === ModuleCreatureArmorSlot.LEFTHAND && isLargeWeapon(currentPC.GetItemInSlot(ModuleCreatureArmorSlot.RIGHTHAND))){
      GameState.MenuManager.InGameConfirm.fromStringRef(STR_OFFHAND_BLOCKED);
      return;
    }

    this.slot = slot;
    this.activeSlot = slot;
    this.equipmentSelectionActive = true;
    this.previewActive = false;
    this.choosingFor = currentPC;
    this.previouslyEquipped = currentPC.GetItemInSlot(slot);
    this.previouslyEquippedOffHand = undefined;
    this.previouslyEquippedOffHandSlot = null;
    this.updateList();

    // Only the "None" row: nothing can go in this slot.
    if(this.LB_ITEMS.children.length <= 1){
      GameState.MenuManager.InGameConfirm.fromStringRef(STR_NOTHING_AVAILABLE);
      this.slot = null;
      this.equipmentSelectionActive = false;
      this.clearPreviewSnapshot();
      this.updateList();
      return;
    }

    this.LBL_SELECTTITLE?.setText(GameState.TLKManager.GetStringById(STR_SELECT_TITLE).Value);
    GameState.TutorialManager?.showWindow?.(TUTORIAL_EQUIP_SLOT);
  }

  /** Keep the previewed item and leave selection mode. */
  commitEquipmentSelection() {
    if(!this.equipmentSelectionActive) return;
    this.clearPreviewSnapshot();
    this.slot = null;
    this.equipmentSelectionActive = false;
    this.previewActive = false;
    this.showCantEquipMessage(false);
    this.updateSelected(undefined);
    this.updateList();
    this.updateInventoryDisplay();
    this.updateListHover(this.activeSlot);
  }

  /**
   * Back while selecting — revert preview and leave selection mode.
   */
  async cancelEquipmentSelection() {
    // The items change hands at once; only their models are still to come.
    const loaded = this.previewActive ? this.revertPreview() : undefined;
    this.commitEquipmentSelection();
    await loaded;
  }

  protected clearPreviewSnapshot() {
    this.choosingFor = undefined;
    this.previouslyEquipped = undefined;
    this.previouslyEquippedOffHand = undefined;
    this.previouslyEquippedOffHandSlot = null;
  }

  /**
   * Changing equipment drops what the character was told to do. In a fight it
   * goes back to a plain attack on the one it was fighting.
   */
  protected resetOrders(creature: Creature) {
    const target = creature.combatRound?.attackTarget;
    creature.clearAllActions(true);
    creature.combatRound?.clearActions();
    if(creature.combatData?.combatState && target) creature.attackCreature(target);
  }

  /**
   * Put on an item from the bag. One taken off earlier may have joined a stack there, so it comes from that.
   * If one just like it is worn already, that is the one, split off such a stack.
   */
  protected async putOn(creature: Creature, slot: number, item: Item): Promise<void> {
    if(isSameItem(creature.GetItemInSlot(slot), item)) return;
    const bag = GameState.InventoryManager?.getInventory() ?? [];
    return creature.equipItem(slot, findInBag(bag, item) ?? item);
  }

  /** Put back what was worn before. Every item is in its place when this returns; the promise is for the models. */
  protected async revertPreview() {
    const currentPC = this.choosingFor ?? this.getActiveCreature();
    const loads: Promise<void>[] = [];
    if(!currentPC || !this.slot) return;

    const current = currentPC.GetItemInSlot(this.slot);
    if((current ?? undefined) !== (this.previouslyEquipped ?? undefined)) this.resetOrders(currentPC);
    if(this.previouslyEquipped){
      if(current !== this.previouslyEquipped){
        loads.push(this.putOn(currentPC, this.slot, this.previouslyEquipped));
      }
    }else if(current){
      currentPC.unequipSlot(this.slot);
    }

    if(this.previouslyEquippedOffHandSlot){
      if(this.previouslyEquippedOffHand){
        loads.push(this.putOn(currentPC, this.previouslyEquippedOffHandSlot, this.previouslyEquippedOffHand));
      }
    }
    await Promise.all(loads);
  }

  /** Whether the item needs an off hand this character can't use (TSL only). */
  protected needsLockedOffHand(_item: EquipListNode): boolean {
    return false;
  }

  /** Picking an entry in the list puts it on to preview it. */
  async previewEquipSelection(item: EquipListNode) {
    if(this._suppressPreview || !this.equipmentSelectionActive || !this.slot) return;

    if(this.needsLockedOffHand(item)){
      this.showCantEquipMessage(true, STR_OFFHAND_LOCKED);
      return;
    }
    const canUse = (item as EquipCanUseNode).equipCanUse ?? 1;
    if(canUse === 2){
      this.showCantEquipMessage(true, STR_CANT_EQUIP);
      return;
    }
    if(canUse === 3){
      this.showCantEquipMessage(true, STR_WEAPON_CONFLICT);
      return;
    }

    this.showCantEquipMessage(false);

    const currentPC = this.getActiveCreature();
    if(!currentPC) return;

    const currentEquipped = currentPC.GetItemInSlot(this.slot);

    if(item instanceof GUIItemNone){
      if(!currentEquipped) return;
      this.previewActive = true;
      this.resetOrders(currentPC);
      // Unequipping main hand with offhand — also drops offhand.
      if(isMainHandSlot(this.slot)){
        const offSlot = getOffHandSlotForMain(this.slot);
        if(offSlot){
          const offItem = currentPC.GetItemInSlot(offSlot);
          if(offItem && !this.previouslyEquippedOffHand){
            this.previouslyEquippedOffHand = offItem;
            this.previouslyEquippedOffHandSlot = offSlot;
            currentPC.unequipSlot(offSlot);
          }
        }
      }
      currentPC.unequipSlot(this.slot);
      this.playGuiSound('gui_invdrop');
      this.updateInventoryDisplay();
      return;
    }

    let targetItem: Item;
    if(item instanceof GUIItemEquipped){
      targetItem = item.node;
    }else if(item instanceof Item){
      targetItem = item;
    }else{
      return;
    }

    if(targetItem === currentEquipped) return;

    this.previewActive = true;
    this.resetOrders(currentPC);
    this.playGuiSound('gui_invselect');
    // Both hands change before anything is waited for, so that Back can't come in between.
    const loads: Promise<void>[] = [];

    // LARGE main-hand preview unequips offhand (weapon_size == 4).
    if(isMainHandSlot(this.slot) && isLargeWeapon(targetItem)){
      const offSlot = getOffHandSlotForMain(this.slot);
      if(offSlot){
        const offItem = currentPC.GetItemInSlot(offSlot);
        if(offItem){
          if(!this.previouslyEquippedOffHand){
            this.previouslyEquippedOffHand = offItem;
            this.previouslyEquippedOffHandSlot = offSlot;
          }
          currentPC.unequipSlot(offSlot);
        }
      }
    }else if(isMainHandSlot(this.slot) && this.previouslyEquippedOffHand && this.previouslyEquippedOffHandSlot){
      // Restoring a non-large main hand — put offhand back if still free.
      if(!currentPC.GetItemInSlot(this.previouslyEquippedOffHandSlot)){
        loads.push(this.putOn(currentPC, this.previouslyEquippedOffHandSlot, this.previouslyEquippedOffHand));
      }
      this.previouslyEquippedOffHand = undefined;
      this.previouslyEquippedOffHandSlot = null;
    }

    loads.push(this.putOn(currentPC, this.slot, targetItem));
    await Promise.all(loads);
    this.updateInventoryDisplay();
  }

  /** Show or hide the can't-equip message in place of the attack figures. */
  showCantEquipMessage(show: boolean, strRef: number = 0) {
    const combatLabels = [
      this.LBL_ATKL, this.LBL_ATKR, this.LBL_TOHITL, this.LBL_TOHITR,
      this.LBL_DEF, this.LBL_VITALITY, this.LBL_ATTACK_INFO, this.LBL_DEF_INFO,
      this.LBL_TOHIT, this.LBL_DAMAGE,
    ];

    if(show){
      for(const lbl of combatLabels){
        lbl?.hide();
      }
      if(strRef){
        this.LBL_CANTEQUIP?.setText(GameState.TLKManager.GetStringById(strRef).Value);
      }
      this.LBL_CANTEQUIP?.show();
      this.BTN_EQUIP.disableSelection = true;
      this.BTN_EQUIP?.setTextColor(0.5, 0.5, 0.5);
    }else{
      this.LBL_CANTEQUIP?.hide();
      this.BTN_EQUIP.disableSelection = false;
      this.BTN_EQUIP?.setTextColor(...rgbArgs(equipStandardColor()));
      for(const lbl of combatLabels){
        lbl?.show();
      }
    }
  }

  updateListHover(slot: number) {
    if(!slot || this.equipmentSelectionActive) return;
    this.activeSlot = slot;
    this.setSlotName(slot);
    this.populateItemList(slot, false);
  }

  updateList() {
    if (!this.equipmentSelectionActive) {
      this.BTN_EQUIP?.hide();
      this.BTN_BACK?.setText(GameState.TLKManager.GetStringById(STR_BACK).Value);
      this.LB_DESC?.hide();
      this.BTN_INV_IMPLANT?.show();
      this.BTN_INV_HEAD?.show();
      this.BTN_INV_HANDS?.show();
      this.BTN_INV_ARM_L?.show();
      this.BTN_INV_BODY?.show();
      this.BTN_INV_ARM_R?.show();
      this.BTN_INV_WEAP_L?.show();
      this.BTN_INV_BELT?.show();
      this.BTN_INV_WEAP_R?.show();
      this.LBL_INV_IMPLANT?.show();
      this.LBL_INV_HEAD?.show();
      this.LBL_INV_HANDS?.show();
      this.LBL_INV_ARM_L?.show();
      this.LBL_INV_BODY?.show();
      this.LBL_INV_ARM_R?.show();
      this.LBL_INV_WEAP_L?.show();
      this.LBL_INV_BELT?.show();
      this.LBL_INV_WEAP_R?.show();
      this.LBL_PORTRAIT?.show();
      this.LBL_PORT_BORD?.show();
      this.LBL_SLOTNAME?.show();
      this.LBL_TXTBAR?.show();
      this.LBL_SELECTTITLE?.setText('');
      this.showCombatStatLabels(true);
    } else {
      this.BTN_EQUIP?.show();
      this.BTN_BACK?.setText(GameState.TLKManager.GetStringById(STR_CANCEL).Value);
      this.LB_DESC?.show();
      this.BTN_INV_IMPLANT?.hide();
      this.BTN_INV_HEAD?.hide();
      this.BTN_INV_HANDS?.hide();
      this.BTN_INV_ARM_L?.hide();
      this.BTN_INV_BODY?.hide();
      this.BTN_INV_ARM_R?.hide();
      this.BTN_INV_WEAP_L?.hide();
      this.BTN_INV_BELT?.hide();
      this.BTN_INV_WEAP_R?.hide();
      this.LBL_INV_IMPLANT?.hide();
      this.LBL_INV_HEAD?.hide();
      this.LBL_INV_HANDS?.hide();
      this.LBL_INV_ARM_L?.hide();
      this.LBL_INV_BODY?.hide();
      this.LBL_INV_ARM_R?.hide();
      this.LBL_INV_WEAP_L?.hide();
      this.LBL_INV_BELT?.hide();
      this.LBL_INV_WEAP_R?.hide();
      this.LBL_PORTRAIT?.hide();
      this.LBL_PORT_BORD?.hide();
      this.LBL_SLOTNAME?.hide();
      this.LBL_TXTBAR?.hide();
    }
    this.updatePartyMemberButtons();

    this.selectedItem = undefined;
    if(!this.equipmentSelectionActive){
      this.updateSelected(undefined);
    }

    if (this.slot) {
      this.setSlotName(this.slot);
      this.populateItemList(this.slot, this.equipmentSelectionActive);
    }
  }

  protected showCombatStatLabels(show: boolean) {
    const labels = [
      this.LBL_ATKL, this.LBL_ATKR, this.LBL_TOHITL, this.LBL_TOHITR,
      this.LBL_DEF, this.LBL_VITALITY, this.LBL_ATTACK_INFO, this.LBL_DEF_INFO,
      this.LBL_TOHIT, this.LBL_DAMAGE,
    ];
    for(const lbl of labels){
      if(show) lbl?.show();
      else lbl?.hide();
    }
  }

  protected setSlotName(slot: ModuleCreatureArmorSlot) {
    const currentPC = this.getActiveCreature();
    if(!currentPC || !this.LBL_SLOTNAME) return;
    const strRef = getSlotNameStrRef(slot, currentPC.getRace());
    if(strRef){
      this.LBL_SLOTNAME.setText(GameState.TLKManager.GetStringById(strRef).Value);
    }
  }

  /**
   * Build LB_ITEMS for a slot (None, Equipped, inventory).
   */
  protected populateItemList(slot: ModuleCreatureArmorSlot, selectDefault: boolean) {
    const currentPC = this.getActiveCreature();
    if(!currentPC) return;

    const equipped = currentPC.GetItemInSlot(slot);
    const getInSlot = (s: ModuleCreatureArmorSlot) => currentPC.GetItemInSlot(s);
    const mainWeapon = getMainWeaponForOffHandSlot(slot, getInSlot);
    // A large weapon leaves nothing to offer for the hand it takes up.
    const inv = slot === ModuleCreatureArmorSlot.LEFTHAND && isLargeWeapon(mainWeapon)
      ? [] : GameState.InventoryManager.getInventory(slot, currentPC);
    const offWeapon = getOffWeaponForMainHandSlot(slot, getInSlot);

    const hideUnequippable = GameState.FeedbackMessageManager?.GetFeedbackTypeEnabled(FeedbackOption.HideUnequippable);

    this._suppressPreview = true;
    this.LB_ITEMS.mutate(tx => {
      tx.clear();
      tx.add(new GUIItemNone());
      if(equipped){
        tx.add(new GUIItemEquipped(equipped));
      }
      for (let i = 0; i < inv.length; i++) {
        const item = inv[i] as Item & { equipCanUse?: number };
        item.equipCanUse = getItemEquipCanUse(item, slot, mainWeapon, offWeapon, currentPC);
        // A clash with the other hand stays listed; only what can't be worn at all goes.
        if(hideUnequippable && !canCreatureEquipItem(currentPC, item)) continue;
        tx.add(item);
      }
    });

    if(selectDefault){
      // The equipped entry starts selected only when the slot is filled.
      // Empty slots leave selection cleared — user must click a row to preview-equip.
      const kids = this.LB_ITEMS.children;
      if(equipped && kids.length > 1){
        this.LB_ITEMS.select(kids[1]);
      }else{
        this.updateSelected(undefined);
      }
    }
    this._suppressPreview = false;
  }

  updateSelected(item: EquipListNode) {
    this.selectedItem = item;
    let description = '';
    if (item instanceof Item) {
      description = item.getPropertyDescription();
    } else if(item instanceof GUIItemEquipped) {
      description = item.node.getPropertyDescription();
    }
    this.LB_DESC?.setItem(description || null);

    if(this.equipmentSelectionActive && item){
      void this.previewEquipSelection(item);
    }
  }

  /**
   * UpdateInventory — slot icons + attack/damage/AC/HP.
   */
  updateInventoryDisplay(force: boolean = false) {
    const currentPC = this.getActiveCreature();
    if(!currentPC) return;

    this.updateSlotIcons(force);
    this.updateWeaponStatLabels(currentPC);
    this.LBL_DEF?.setText(String(currentPC.getDisplayedAC()));
    this.LBL_VITALITY?.setText(currentPC.getHP() + '/' + currentPC.getMaxHP());
  }

  protected updateWeaponStatLabels(currentPC: Creature) {
    const rWeap = currentPC.GetItemInSlot(ModuleCreatureArmorSlot.RIGHTHAND);
    const lWeap = currentPC.GetItemInSlot(ModuleCreatureArmorSlot.LEFTHAND);
    const twoHand = isTwoHandedWeapon(rWeap);

    this.showWeaponStats(currentPC, rWeap, false, this.LBL_ATKR, this.LBL_TOHITR);

    // A double weapon shows its second blade in the off hand.
    const offWeapon = twoHand ? rWeap : lWeap;
    if(offWeapon){
      this.showWeaponStats(currentPC, offWeapon, true, this.LBL_ATKL, this.LBL_TOHITL);
    }else{
      this.setStatLabel(this.LBL_ATKL, '', false);
      this.setStatLabel(this.LBL_TOHITL, '', false);
    }
  }

  /** Damage and to-hit of one hand; without a weapon, of bare hands. K1 shows better numbers in green. */
  private showWeaponStats(creature: Creature, weapon: Item | undefined, offHand: boolean, damage: GUILabel, toHit: GUILabel) {
    const range = getEquipScreenDamageRange(creature, weapon, offHand);
    const attack = getEquipScreenAttackBonus(creature, weapon, offHand);
    const better = GameState.GameKey !== GameEngineType.TSL && !!weapon && attack > creature.getBaseAttackBonus();
    this.setStatLabel(damage, formatDamageRange(range.min, range.max), !!weapon && range.better);
    this.setStatLabel(toHit, formatAttackBonus(attack), better);
  }

  protected setStatLabel(label: GUILabel | undefined, text: string, better: boolean) {
    if(!label) return;
    label.setText(text);
    const c = better ? EQUIP_COLOR_GREEN : equipStandardColor();
    label.setTextColor(c.r, c.g, c.b);
  }

  /**
   * Draw a slot's item. A large or two-handed weapon in the main hand also
   * shows, faded, in the off hand it takes up.
   */
  protected drawSlotIcon(slot: ModuleCreatureArmorSlot, label: GUILabel | undefined, currentPC: Creature, force: boolean) {
    if(!label) return;
    const main = getMainWeaponForOffHandSlot(slot, (s) => currentPC.GetItemInSlot(s));
    const mirrored = isLargeWeapon(main) || isTwoHandedWeapon(main);
    const item = mirrored ? main : currentPC.GetItemInSlot(slot);
    const icon = item
      ? 'i' + item.baseItem.itemClass + '_' + ('000' + item.getModelVariation()).slice(-3)
      : getEmptySlotIcon(slot, currentPC.getRace());
    if(force || label.getFillTextureName() != icon){
      label.setFillTextureName(icon);
    }
    if(isOffHandSlot(slot)) label.borderAlpha = mirrored ? 0.25 : 1;
  }

  updateSlotIcons(force: boolean = false) {
    const currentPC = this.getActiveCreature();
    if(!currentPC) return;

    const race = currentPC.getRace();
    // Humans (6) and droids (5) both use the paper-doll slot icons.
    if (race !== 6 && race !== 5) {
      return;
    }

    const slots: [ModuleCreatureArmorSlot, GUILabel][] = [
      [ModuleCreatureArmorSlot.IMPLANT, this.LBL_INV_IMPLANT],
      [ModuleCreatureArmorSlot.HEAD, this.LBL_INV_HEAD],
      [ModuleCreatureArmorSlot.ARMS, this.LBL_INV_HANDS],
      [ModuleCreatureArmorSlot.LEFTARMBAND, this.LBL_INV_ARM_L],
      [ModuleCreatureArmorSlot.ARMOR, this.LBL_INV_BODY],
      [ModuleCreatureArmorSlot.RIGHTARMBAND, this.LBL_INV_ARM_R],
      [ModuleCreatureArmorSlot.LEFTHAND, this.LBL_INV_WEAP_L],
      [ModuleCreatureArmorSlot.BELT, this.LBL_INV_BELT],
      [ModuleCreatureArmorSlot.RIGHTHAND, this.LBL_INV_WEAP_R],
    ];

    for(const [slot, lbl] of slots){
      this.drawSlotIcon(slot, lbl, currentPC, force);
    }
  }

  /** Backing out of a slot's item list stays on the screen, so it clicks. */
  protected getBackSound(): string {
    return this.equipmentSelectionActive ? 'gui_click' : super.getBackSound();
  }

  updateCharacterStats(){
    this.selectedControl = this.defaultControl;
    if(this.equipmentSelectionActive && this.previewActive){
      void this.revertPreview();
    }
    this.previewActive = false;
    this.equipmentSelectionActive = false;
    this.clearPreviewSnapshot();
    this.refreshCharacterPanel();
  }

  protected refreshCharacterPanel() {
    const currentPC = this.getActiveCreature();
    if (!currentPC) {
      return;
    }
    this.LB_DESC?.setItem(null);
    this.LB_ITEMS?.setItems([]);
    if(this.LBL_PORTRAIT && this.LBL_PORTRAIT.getFillTextureName() != currentPC.getPortraitResRef()){
      this.LBL_PORTRAIT.setFillTextureName(currentPC.getPortraitResRef());
    }
    this.updateInventoryDisplay(true);
    this.updateList();
    this.updatePartyMemberButtons();
    this.updateListHover(this.activeSlot);
  }

  /** The change buttons, which are away while an item is being chosen. */
  updatePartyMemberButtons(){
    if(this.crew.isActive()){
      this.crew.draw(this, !this.equipmentSelectionActive);
      return;
    }
    this.crew.drawArrows(this, false);
    this.BTN_CHANGE1?.hide();
    this.BTN_CHANGE2?.hide();
    if(this.equipmentSelectionActive) return;
    for (let i = 0; i < GameState.PartyManager.party.length; i++) {
      if (i == 0) { continue; }
      
      const btn_change = this.getControlByName('BTN_CHANGE' + i);
      if(!btn_change){ continue; }

      const partyMember = GameState.PartyManager.party[i];
      if(!partyMember){ continue; }

      btn_change.show();
      const portraitResRef = partyMember.getPortraitResRef();
      if (btn_change.getFillTextureName() != portraitResRef) {
        btn_change.setFillTextureName(portraitResRef);
      }
    }
  }

  show() {
    super.show();
    this.crew.reset();
    this.crew.refresh();
    GameState.PartyManager.equippingCrew = undefined;
    this.manager.MenuTop.LBLH_EQU.onHoverIn();
    this.equipmentSelectionActive = false;
    this.previewActive = false;
    this.clearPreviewSnapshot();
    this.selectedControl = this.defaultControl;
    this.showCantEquipMessage(false);
    this.updateList();
    this.updateCharacterStats();
    this.updatePartyMemberButtons();
  }

  hide() {
    super.hide();
    GameState.PartyManager.equippingCrew = undefined;
  }

  triggerControllerAPress() {
    if (this.equipmentSelectionActive) {
      this.BTN_EQUIP.click();
    } else if (this.selectedControl) {
      this.selectedControl.click();
    }
  }

  triggerControllerBumperLPress() {
    this.manager.MenuTop.BTN_OPT.click();
  }

  triggerControllerBumperRPress() {
    this.manager.MenuTop.BTN_INV.click();
  }

  triggerControllerDUpPress() {
    if (this.equipmentSelectionActive) {
      this.LB_ITEMS.directionalNavigate('up');
    } else {
      this.BTN_INV_IMPLANT.onHoverOut();
      this.BTN_INV_HEAD.onHoverOut();
      this.BTN_INV_HANDS.onHoverOut();
      this.BTN_INV_ARM_L.onHoverOut();
      this.BTN_INV_BODY.onHoverOut();
      this.BTN_INV_ARM_R.onHoverOut();
      this.BTN_INV_WEAP_L.onHoverOut();
      this.BTN_INV_BELT.onHoverOut();
      this.BTN_INV_WEAP_R.onHoverOut();
      if (this.selectedControl == this.BTN_INV_IMPLANT) {
      } else if (this.selectedControl == this.BTN_INV_HEAD) {
      } else if (this.selectedControl == this.BTN_INV_HANDS) {
      } else if (this.selectedControl == this.BTN_INV_ARM_L) {
        this.selectedControl = this.BTN_INV_IMPLANT;
      } else if (this.selectedControl == this.BTN_INV_BODY) {
        this.selectedControl = this.BTN_INV_HEAD;
      } else if (this.selectedControl == this.BTN_INV_ARM_R) {
        this.selectedControl = this.BTN_INV_HANDS;
      } else if (this.selectedControl == this.BTN_INV_WEAP_L) {
        this.selectedControl = this.BTN_INV_ARM_L;
      } else if (this.selectedControl == this.BTN_INV_BELT) {
        this.selectedControl = this.BTN_INV_BODY;
      } else if (this.selectedControl == this.BTN_INV_WEAP_R) {
        this.selectedControl = this.BTN_INV_ARM_R;
      }
      if (this.selectedControl) {
        this.selectedControl.onHoverIn();
      }
    }
  }

  triggerControllerDDownPress() {
    if (this.equipmentSelectionActive) {
      this.LB_ITEMS.directionalNavigate('down');
    } else {
      this.BTN_INV_IMPLANT.onHoverOut();
      this.BTN_INV_HEAD.onHoverOut();
      this.BTN_INV_HANDS.onHoverOut();
      this.BTN_INV_ARM_L.onHoverOut();
      this.BTN_INV_BODY.onHoverOut();
      this.BTN_INV_ARM_R.onHoverOut();
      this.BTN_INV_WEAP_L.onHoverOut();
      this.BTN_INV_BELT.onHoverOut();
      this.BTN_INV_WEAP_R.onHoverOut();
      if (this.selectedControl == this.BTN_INV_IMPLANT) {
        this.selectedControl = this.BTN_INV_ARM_L;
      } else if (this.selectedControl == this.BTN_INV_HEAD) {
        this.selectedControl = this.BTN_INV_BODY;
      } else if (this.selectedControl == this.BTN_INV_HANDS) {
        this.selectedControl = this.BTN_INV_BODY;
      } else if (this.selectedControl == this.BTN_INV_ARM_L) {
        this.selectedControl = this.BTN_INV_WEAP_L;
      } else if (this.selectedControl == this.BTN_INV_BODY) {
        this.selectedControl = this.BTN_INV_BELT;
      } else if (this.selectedControl == this.BTN_INV_ARM_R) {
        this.selectedControl = this.BTN_INV_WEAP_R;
      } else if (this.selectedControl == this.BTN_INV_WEAP_L) {
      } else if (this.selectedControl == this.BTN_INV_BELT) {
      } else if (this.selectedControl == this.BTN_INV_WEAP_R) {
      }
      if (this.selectedControl) {
        this.selectedControl.onHoverIn();
      }
    }
  }

  triggerControllerDLeftPress() {
    if (this.equipmentSelectionActive) {
    } else {
      this.BTN_INV_IMPLANT.onHoverOut();
      this.BTN_INV_HEAD.onHoverOut();
      this.BTN_INV_HANDS.onHoverOut();
      this.BTN_INV_ARM_L.onHoverOut();
      this.BTN_INV_BODY.onHoverOut();
      this.BTN_INV_ARM_R.onHoverOut();
      this.BTN_INV_WEAP_L.onHoverOut();
      this.BTN_INV_BELT.onHoverOut();
      this.BTN_INV_WEAP_R.onHoverOut();
      if (this.selectedControl == this.BTN_INV_IMPLANT) {
      } else if (this.selectedControl == this.BTN_INV_HEAD) {
        this.selectedControl = this.BTN_INV_IMPLANT;
      } else if (this.selectedControl == this.BTN_INV_HANDS) {
        this.selectedControl = this.BTN_INV_HEAD;
      } else if (this.selectedControl == this.BTN_INV_ARM_L) {
      } else if (this.selectedControl == this.BTN_INV_BODY) {
        this.selectedControl = this.BTN_INV_ARM_L;
      } else if (this.selectedControl == this.BTN_INV_ARM_R) {
        this.selectedControl = this.BTN_INV_BODY;
      } else if (this.selectedControl == this.BTN_INV_WEAP_L) {
      } else if (this.selectedControl == this.BTN_INV_BELT) {
        this.selectedControl = this.BTN_INV_WEAP_L;
      } else if (this.selectedControl == this.BTN_INV_WEAP_R) {
        this.selectedControl = this.BTN_INV_BELT;
      }
      if (this.selectedControl) {
        this.selectedControl.onHoverIn();
      }
    }
  }

  triggerControllerDRightPress() {
    if (this.equipmentSelectionActive) {
    } else {
      this.BTN_INV_IMPLANT.onHoverOut();
      this.BTN_INV_HEAD.onHoverOut();
      this.BTN_INV_HANDS.onHoverOut();
      this.BTN_INV_ARM_L.onHoverOut();
      this.BTN_INV_BODY.onHoverOut();
      this.BTN_INV_ARM_R.onHoverOut();
      this.BTN_INV_WEAP_L.onHoverOut();
      this.BTN_INV_BELT.onHoverOut();
      this.BTN_INV_WEAP_R.onHoverOut();
      if (this.selectedControl == this.BTN_INV_IMPLANT) {
        this.selectedControl = this.BTN_INV_HEAD;
      } else if (this.selectedControl == this.BTN_INV_HEAD) {
        this.selectedControl = this.BTN_INV_HANDS;
      } else if (this.selectedControl == this.BTN_INV_HANDS) {
      } else if (this.selectedControl == this.BTN_INV_ARM_L) {
        this.selectedControl = this.BTN_INV_BODY;
      } else if (this.selectedControl == this.BTN_INV_BODY) {
        this.selectedControl = this.BTN_INV_ARM_R;
      } else if (this.selectedControl == this.BTN_INV_ARM_R) {
      } else if (this.selectedControl == this.BTN_INV_WEAP_L) {
        this.selectedControl = this.BTN_INV_BELT;
      } else if (this.selectedControl == this.BTN_INV_BELT) {
        this.selectedControl = this.BTN_INV_WEAP_R;
      } else if (this.selectedControl == this.BTN_INV_WEAP_R) {
      }
      if (this.selectedControl) {
        this.selectedControl.onHoverIn();
      }
    }
  }

  triggerControllerLStickYPress(positive = false) {
    if (positive) {
      this.LB_DESC.scrollUp();
    } else {
      this.LB_DESC.scrollDown();
    }
  }
  

  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    if(this.equipmentSelectionActive) this.addPadGlyph(glyphs, 'a', this.BTN_EQUIP);
    return glyphs;
  }

}
