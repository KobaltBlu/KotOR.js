import { GameEngineType } from "@core/enums/engine/GameEngineType";
import {
  applyUpgradeBit, buildSessionSlots, getCrystalTemplate, getUpgradableType, listCompatibleComponents, reserveInventoryUnit,
  returnInventoryUnit, UpgradeCategory,
} from "@engine/games/itemUpgrade";
import { canCreatureEquipItem } from "@engine/menu/actionMenuUsable";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { bagOf, openBag } from "@engine/multiplayer/bags/guestBags";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import type { UpgradeChoices } from "@engine/multiplayer/orders/workOrders";
import { GEAR_SLOTS, gearIn } from "@engine/multiplayer/shared/sharedTopics";
import { GameState } from "@engine/runtime/GameState";

function findItem(id: number): { item: Item; wearer?: Creature; slot?: number } | undefined {
  const item = GameState.InventoryManager.inventory.find((i) => i.id === id);
  if(item) return { item };
  for(const wearer of GameState.PartyManager.party){
    // What someone else wears is theirs to change.
    if(!wearer || bagOf(wearer) !== openBag()) continue;
    for(const slot of GEAR_SLOTS){
      const worn = gearIn(wearer, slot);
      if(worn?.id === id) return { item: worn, wearer, slot: ModuleCreatureArmorSlot[slot] };
    }
  }
  return undefined;
}

/** Fits parts from the party's stock to an item, by the workbench's own rules. */
export function upgradeItem(id: number, choices: UpgradeChoices): void {
  const found = findItem(id);
  if(!found) throw new OrderRefused('You don\'t have that item');
  const { wearer, slot } = found;
  const category = getUpgradableType(found.item);
  if(category === UpgradeCategory.NONE) throw new OrderRefused('That item can\'t be upgraded');
  const isTSL = GameState.GameKey === GameEngineType.TSL;

  const wanted = choices.map(({ slot: index, row }) => {
    const slots = buildSessionSlots(found.item, category);
    const now = slots[index];
    if(!now) throw new OrderRefused('That item has no such slot');
    if(now.upgradeRow === row) return undefined;
    if(row < 0){
      if(now.info.isCrystal) throw new OrderRefused('A lightsaber needs a crystal');
      return { index, row, part: undefined };
    }
    const choice = listCompatibleComponents(found.item, category, index, slots).find((c) => c.rowIndex === row);
    if(!choice?.item || choice.locked) throw new OrderRefused('You don\'t have that part, or it doesn\'t fit');
    return { index, row, part: choice.item };
  }).filter((change) => !!change);
  if(!wanted.length) return;

  if(wearer && slot !== undefined) wearer.unequipSlot(slot);
  const stock = GameState.InventoryManager;
  // Taking it off may have put it in a stack of the same item.
  const held = stock.inventory.includes(found.item) ? found.item : stock.getItemByTag(found.item.getTag()) as Item | undefined;
  let item = (held && reserveInventoryUnit(held)) || found.item;

  let crystal = '';
  for(const { index, row, part } of wanted){
    const now = buildSessionSlots(item, category)[index];
    const unit = part && reserveInventoryUnit(part);
    if(now.component) returnInventoryUnit(now.component);
    if(now.info.isCrystal){
      crystal = getCrystalTemplate(row, item);
      continue;
    }
    if(isTSL && now.component) item.removeUpgradeProperties(index);
    if(now.upgradeRow >= 0) applyUpgradeBit(item, now.upgradeRow, false);
    if(isTSL) item.setUpgradeSlot(index, row);
    if(row >= 0){
      applyUpgradeBit(item, row, true);
      if(isTSL && unit) item.addUpgradeProperties(unit, index);
    }
  }
  if(crystal && crystal !== item.getTag()){
    const recut = GameState.Module.Area.Item.FromResRef(crystal);
    if(recut){
      recut.copyUpgradeStateFrom(item);
      recut.upgrades = item.upgrades;
      item = recut;
    }
  }
  if(wearer && slot !== undefined && canCreatureEquipItem(wearer, item)) void wearer.equipItem(slot, item);
  else returnInventoryUnit(item);
}
