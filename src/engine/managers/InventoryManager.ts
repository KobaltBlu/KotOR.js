import { placeInOrder, stackOnto } from "@engine/items/itemStacking";
import { logCreditsChange } from "@engine/items/creditsLog";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { ResourceLoader } from "@engine/loaders";
import * as path from "path";
import { CurrentGame } from "@engine/save/CurrentGame";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { notifyModuleItemAcquired } from "@engine/actions/itemTransfer";
import { GameState } from "@engine/runtime/GameState";
import { BaseItemType } from "@core/enums/combat/BaseItemType";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { UIIconTimerType } from "@engine/enums/engine/UIIconTimerType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { bagHolding, carriedElsewhere, mainBag, openBag } from "@engine/multiplayer/bags/guestBags";
import { isPrivateItem } from "@engine/multiplayer/private-talks/privateThings";
// import { PartyManager } from "@engine/managers/PartyManager";

/** "Acquired <CUSTOM0> Components." / "Acquired <CUSTOM0> Chemicals." */
const TLK_ACQUIRED_COMPONENTS = 128117;
const TLK_ACQUIRED_CHEMICALS = 128118;
const MAX_CRAFTING_MATERIAL = 999999999;

const SIDE_DECK_RESREF = 'g_i_pazsidebd001';
/** baseitems ItemType of the Pazaak side deck. */
const ITEM_TYPE_SIDE_DECK = 0x2b;

/**
 * InventoryManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file InventoryManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InventoryManager {
  static inventory: Item[] = [];

  static getInventory( slot = 0, creature?: Creature ){
    if(!slot){
      return InventoryManager.inventory;
    }else{
      let equippable = [];
      for(let i = 0; i < InventoryManager.inventory.length; i++){
        let item = InventoryManager.inventory[i];
        if( InventoryManager.isItemUsableInSlot(item, slot) && InventoryManager.isItemUsableBy(item, creature)){
          equippable.push(item);
        }
      }
      return equippable;
    }
  }

  static getNonQuestInventory( slot = 0, creature?: Creature ){
    if(!slot){
      let equippable = [];
      for(let i = 0; i < InventoryManager.inventory.length; i++){
        let item = InventoryManager.inventory[i];
        if(!item.plot){
          equippable.push(item);
        }
      }
      return equippable;
    }else{
      let equippable = [];
      for(let i = 0; i < InventoryManager.inventory.length; i++){
        let item = InventoryManager.inventory[i];
        if(InventoryManager.isItemUsableInSlot(item, slot) && InventoryManager.isItemUsableBy(item, creature)){
          equippable.push(item);
        }
      }
      return equippable;
    }
  }

  static getQuestInventory(slot = 0, creature?: Creature){
    if(!slot){
      let equippable = [];
      for(let i = 0; i < InventoryManager.inventory.length; i++){
        let item = InventoryManager.inventory[i];
        if(item.plot){
          equippable.push(item);
        }
      }
      return equippable;
    }else{
      let equippable = [];
      for(let i = 0; i < InventoryManager.inventory.length; i++){
        let item = InventoryManager.inventory[i];
        if(InventoryManager.isItemUsableInSlot(item, slot) && InventoryManager.isItemUsableBy(item, creature)){
          equippable.push(item);
        }
      }
      return equippable;
    }
  }

  static getSellableInventory(slot = 0, creature?: Creature){
    return InventoryManager.getNonQuestInventory(slot, creature);
  }

  static isItemUsableBy( item?: Item, creature?: Creature): boolean {
    // if(!(item instanceof Item) || !(creature instanceof Creature))
      // return false;

    let droidorhuman = item.baseItem.droidOrHuman;
    
    return !droidorhuman || (
      (droidorhuman == 1 && creature.getRace() == 6) ||
      (droidorhuman == 2 && creature.getRace() == 5)
    );
    
  }

  /**
   * TSL's second weapon set takes the same weapons as the first; items only
   * name the first set's slots.
   */
  static isItemUsableInSlot( item: Item, slot: any ): boolean {
    let baseItem = item.baseItem;
    if(slot === ModuleCreatureArmorSlot.RIGHTHAND2) slot |= ModuleCreatureArmorSlot.RIGHTHAND;
    if(slot === ModuleCreatureArmorSlot.LEFTHAND2) slot |= ModuleCreatureArmorSlot.LEFTHAND;
    return (baseItem.equipableSlots & slot || baseItem.equipableSlots === slot) ? true : false;
  }

  /** Empty the party inventory (before a save's items are restored). */
  static clearInventory(){
    InventoryManager.inventory.length = 0;
  }

  /**
   * After a module change resets the object list: the party's carried items
   * live on as the same objects, so put each back under its own ObjectId (a
   * colliding id is reallocated). Id-based actions such as item casts
   * (medpacs, grenades) resolve their item through this list.
   */
  static registerCarriedItems(){
    for(const item of InventoryManager.everythingCarried()){
      if(item){
        GameState.GameObjectManager.RegisterObject(item);
      }
    }
  }

  /**
   * TSL counts chemicals and components on the party instead of carrying them
   * as items. Returns true when the item was one and has been counted.
   */
  static stockCraftingMaterial(item: Item, limitOne = false): boolean {
    if(GameState.GameKey != GameEngineType.TSL) return false;
    const baseItemId = item.getBaseItemId();
    const isChemical = baseItemId == BaseItemType.TSL_CHEMICALS;
    if(!isChemical && baseItemId != BaseItemType.TSL_COMPONENTS) return false;

    const counter = isChemical ? 'ChemicalCount' : 'ComponentCount';
    const held = GameState.PartyManager[counter] | 0;
    const amount = limitOne ? 1 : item.getStackSize();
    const total = Math.min(held + amount, MAX_CRAFTING_MATERIAL);
    GameState.PartyManager[counter] = total;
    if(total != held){
      GameState.FeedbackMessageManager.AddStrRef(
        isChemical ? TLK_ACQUIRED_CHEMICALS : TLK_ACQUIRED_COMPONENTS, [String(total - held)]
      );
    }
    return true;
  }

  /** What another player gets or loses is no news for this one. */
  static #showIcon(type: UIIconTimerType): void {
    if(!openBag()) GameState.UINotificationManager.EnableUINotificationIconType(type);
  }

  /** The first card the party picks up comes with the box to keep them in. */
  static addSideDeck(){
    if(InventoryManager.inventory.some((item) => item.baseItem?.itemType === ITEM_TYPE_SIDE_DECK)) return;
    const buffer = ResourceLoader.loadCachedResource(ResourceTypes.uti, SIDE_DECK_RESREF);
    if(buffer) InventoryManager.addItem(new GFFObject(buffer));
  }

  static addItem(template: GFFObject|Item = new GFFObject(), limitOne = false): Item {

    let item: Item;
    if(template instanceof GFFObject){
      item = new GameState.Module.Area.Item(template);
    }else if(template instanceof GameState.Module.Area.Item){
      item = template;
    }

    if(!(item instanceof GameState.Module.Area.Item)){
      throw 'You can only add an item of type Item to an inventory';
    }

    item.initProperties();
    // CreatureAcquireItem / SellItem clear Infinite (bit 2) on
    // copies that enter creature inventory — Infinite is store-stock only.
    item.setInfinite(0);
    if(InventoryManager.stockCraftingMaterial(item, limitOne)){
      return undefined;
    }
    if(item.getBaseItemId() == BaseItemType.CREDITS){
      const held = GameState.PartyManager.Gold;
      GameState.PartyManager.AddGold(item.getStackSize());
      logCreditsChange(GameState.PartyManager.getCurrentPlayer?.(), GameState.PartyManager.Gold - held);
      GameState.UINotificationManager.EnableUINotificationIconType(UIIconTimerType.CREDITS_RECEIVED);
    }else if(item.getBaseItemId() == BaseItemType.PAZAAK_CARD){
      GameState.PazaakManager.AddCard(
        GameState.PazaakManager.CardFromModelVariation(item.getModelVariation()),
        item.getStackSize()
      );
      InventoryManager.addSideDeck();
      InventoryManager.#showIcon(UIIconTimerType.ITEM_RECEIVED);
    }else{
      if(!item.load()){
        item.destroy();
        return undefined;
      }
      InventoryManager.#showIcon(UIIconTimerType.ITEM_RECEIVED);
      if(limitOne) item.setStackSize(1);
      const stack = stackOnto(InventoryManager.inventory, item);
      if(stack){
        // Older saves can hold party stacks still marked as endless store stock.
        stack.setInfinite(0);
        return stack;
      }
      placeInOrder(InventoryManager.inventory, item);
      item.setPossessor(GameState.PartyManager.Player);
      return item;
    }

  }

  /**
   * Add an item the party acquired (picked up, looted, given, created on it):
   * the item, or the stack it merges into, is flagged new for the inventory.
   */
  static acquireItem(template: GFFObject|Item = new GFFObject(), limitOne = false): Item {
    const item = InventoryManager.addItem(template, limitOne);
    if(item && InventoryManager.inventory.includes(item)){
      item.newItem = 1;
    }
    return item;
  }

  /**
   * Loot a container: move every item into the party inventory once, whole
   * stack at a time, emptying `items`. Each item fires the module's
   * OnAcquireItem (e.g. the rakghoul serum journal update on the dead Sith in
   * the Taris Undercity).
   */
  static acquireItems(items: Item[]){
    while(items.length){
      const item = InventoryManager.acquireItem(items.pop());
      if(item) notifyModuleItemAcquired(item, GameState.PartyManager.getCurrentPlayer());
    }
  }

  static removeItemByResRef(resRef = '', nCount = 1){
    let item = InventoryManager.getItemByTag(resRef);
    if(item){
      InventoryManager.#showIcon(UIIconTimerType.ITEM_LOST);
      let idx = InventoryManager.inventory.indexOf(item);
      if(nCount < item.getStackSize()){
        item.setStackSize( (item.getStackSize() - nCount) || 1 );
      }else{
        InventoryManager.inventory.splice(idx, 1);
      }
    }
  }

  /**
   * Remove items from the party inventory. Given an Item, returns what was
   * taken: the item itself when none is left, else a copy split off its stack.
   */
  static removeItem(item?: string|Item, nCount = 1): Item | undefined {
    if(typeof item === 'string'){
      InventoryManager.removeItemByResRef(item, nCount);
    }else if(item instanceof GameState.Module.Area.Item){
      const bag = bagHolding(item);
      const idx = bag ? bag.indexOf(item) : -1;
      if(bag && idx >= 0){
        InventoryManager.#showIcon(UIIconTimerType.ITEM_LOST);
        if(nCount >= item.getStackSize()){
          bag.splice(idx, 1);
          return item;
        }
        return item.split(nCount);
      }else{
        //Item not in inventory
      }
    }else{
      console.warn('InventoryManager.removeItem() unknown item', item, nCount);
    }
    return undefined;
  }

  /** What every player carries, starting with the bag in use. */
  static everythingCarried(): Item[] {
    return [...InventoryManager.inventory, ...carriedElsewhere()];
  }

  /** An item one of the other players carries, for quests that ask after it. */
  static findElsewhere(sTag = ''): Item | undefined {
    const tag = sTag.toLowerCase();
    if(isPrivateItem(tag)) return undefined;
    return carriedElsewhere().find((item) => item.getTag().toLowerCase() === tag);
  }

  static getItemByTag(sTag = ''){
    for(let i = 0; i < InventoryManager.inventory.length; i++){
      let item = InventoryManager.inventory[i];
      if(item.getTag().toLowerCase() == sTag.toLowerCase())
        return item;
    }
    return false;
  }

  static itemFromJSON(json: any = {}){
    let item: any = {};
    let props = json.fields;
    for(let fieldName in props){
      let field = props[fieldName];
      if(field.type == 15){
        item[fieldName] = [];
        for(let i = 0; i < field.structs.length; i++){
          item[fieldName].push(InventoryManager.itemFromJSON(field.structs[i]));
        }
      }else{
        item[fieldName] = field.value;
      }
    }
    return item;
  }

  static async Save(){
    const gff = new GFFObject();
    gff.FileType = 'INV ';

    const itemList = gff.RootNode.addField( new GFFField( GFFDataType.LIST, 'ItemList' ));
    for(const item of mainBag()) itemList.addChildStruct( item.save() );

    await gff.export( path.join( CurrentGame.gameinprogress_dir, 'inventory.res') );
    return gff;
  }

}
