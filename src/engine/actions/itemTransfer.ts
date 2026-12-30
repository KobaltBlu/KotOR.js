import { BaseItemType } from "@core/enums/combat/BaseItemType";
import { UIIconTimerType } from "@engine/enums/engine/UIIconTimerType";
import { SignalEventType } from "@core/enums/events/SignalEventType";
import { GameState } from "@engine/runtime/GameState";
import { StatusUpdate } from "@engine/rules/StatusSummary";
import type { Item } from "@engine/module/Item";
import { bagOf, carrierOf, openBag, withBagOf } from "@engine/multiplayer/bags/guestBags";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import { tellBagOwner } from "@engine/multiplayer/multiplayerRole";
import { isGuestHero } from "@engine/multiplayer/hero/storyParty";
import { logCreditsChange } from "@engine/items/creditsLog";
import type { GameObject } from "@engine/module/game-object/GameObject";

import { isCreature } from "@engine/module/guards/isCreature";
import { isItem } from "@engine/module/guards/isItem";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { isStore } from "@engine/module/guards/isStore";

/**
 * baseitems.2da itemtype values used by give-item action.
 * CREDITS → RemoveGold path; PAZAAK_CARD → RemovePazaakCard.
 */
export const ITEM_TYPE_CREDITS = 0x17;
export const ITEM_TYPE_PAZAAK_CARD = 0x2a;

/** UpdateStatus ids from Give/Take. */
export const UPDATE_STATUS_ITEM_GIVEN = 7;
export const UPDATE_STATUS_ITEM_TAKEN = 8;

export function getItemTypeCategory(item: Item): number {
  const from2da = item?.baseItem?.itemType;
  if (typeof from2da === "number" && from2da >= 0) {
    return from2da | 0;
  }
  if (item?.baseItemId === BaseItemType.CREDITS) {
    return ITEM_TYPE_CREDITS;
  }
  if (item?.baseItemId === BaseItemType.PAZAAK_CARD) {
    return ITEM_TYPE_PAZAAK_CARD;
  }
  return -1;
}

export function isCreditsItem(item: Item): boolean {
  return getItemTypeCategory(item) === ITEM_TYPE_CREDITS
    || item?.baseItemId === BaseItemType.CREDITS;
}

export function isPazaakCardItem(item: Item): boolean {
  return getItemTypeCategory(item) === ITEM_TYPE_PAZAAK_CARD
    || item?.baseItemId === BaseItemType.PAZAAK_CARD;
}

export function isPartyCreature(obj: GameObject | undefined): boolean {
  if (!isCreature(obj)) {
    return false;
  }
  return !!(obj.isPartyMember?.() || obj.isPC || GameState.PartyManager.party.indexOf(obj) >= 0);
}

/**
 * SplitItem — detach nCount from a stack.
 * nCount ≤ 0 or ≥ stack → returns the original item (no split).
 */
export function splitItemStack(item: Item, nCount: number): Item {
  if (!item) {
    return item;
  }
  const stack = item.getStackSize?.() ?? 1;
  const count = nCount | 0;
  if (count <= 0 || count >= stack) {
    return item;
  }
  return item.split(count);
}

function changePartyGold(owner: GameObject, change: number): void {
  const held = GameState.PartyManager.Gold;
  GameState.PartyManager.AddGold(change);
  logCreditsChange(owner, GameState.PartyManager.Gold - held);
}

function removeGoldFromOwner(owner: GameObject, amount: number): void {
  const n = Math.max(0, amount | 0);
  if (!n) {
    return;
  }
  if (isPartyCreature(owner)) {
    withBagOf(owner, () => changePartyGold(owner, -n));
  } else if (isCreature(owner)) {
    owner.removeGold(n);
  }
}

function addGoldToOwner(owner: GameObject, amount: number): void {
  const n = Math.max(0, amount | 0);
  if (!n) {
    return;
  }
  if (isPartyCreature(owner)) {
    withBagOf(owner, () => changePartyGold(owner, n));
  } else if (isCreature(owner)) {
    owner.addGold(n);
  }
}

/** Take the cards an item stands for out of the party's collection. */
export function removePazaakCardFromParty(item: Item): void {
  const manager = GameState.PazaakManager;
  manager?.RemoveCard(manager.CardFromModelVariation(item.getModelVariation()), item.getStackSize());
}

/** The guest's bag that a party member gives from and takes into; undefined when it is the host's. */
export function bagUsedBy(owner: GameObject | undefined): Bag | undefined {
  return isGuestHero(owner) ? bagOf(owner) : openBag();
}

export function showGiveTakeStatus(updateStatusId: number, itemName?: string, bag?: Bag): void {
  if (tellBagOwner(bag, updateStatusId, 0, itemName)) return;
  if (updateStatusId === UPDATE_STATUS_ITEM_GIVEN && itemName) {
    GameState.StatusSummaryManager?.AddItemReceived(itemName);
  } else {
    GameState.StatusSummaryManager?.UpdateStatus(updateStatusId);
  }
  const mgr = GameState.UINotificationManager;
  if (!mgr?.EnableUINotificationIconType) {
    return;
  }
  if (updateStatusId === UPDATE_STATUS_ITEM_GIVEN) {
    mgr.EnableUINotificationIconType(UIIconTimerType.ITEM_RECEIVED);
  } else if (updateStatusId === UPDATE_STATUS_ITEM_TAKEN) {
    mgr.EnableUINotificationIconType(UIIconTimerType.ITEM_LOST);
  }
}

/**
 * Move possession of `item` onto `target` (creature / placeable / container item).
 * Mirrors AcquireItem success path used by Give/Take.
 */
export function acquireItem(
  target: GameObject,
  item: Item,
  options: {
    addAsItem?: boolean;
    displayStatus?: boolean;
    statusId?: number;
  } = {},
): boolean {
  if (!target || !item) {
    return false;
  }

  const addAsItem = options.addAsItem !== false;

  if (!addAsItem && isCreditsItem(item)) {
    const amount = item.getStackSize?.() ?? 1;
    addGoldToOwner(target, amount);
    if (options.displayStatus && isPartyCreature(target) && !tellBagOwner(bagOf(target), StatusUpdate.CREDITS, amount)) {
      GameState.StatusSummaryManager?.UpdateStatus(StatusUpdate.CREDITS, amount);
      GameState.UINotificationManager?.EnableUINotificationIconType?.(
        UIIconTimerType.CREDITS_RECEIVED,
      );
    }
    return true;
  }

  let held: Item | undefined = item;
  if (isPartyCreature(target)) {
    held = asGuestHero(target, () => GameState.InventoryManager.acquireItem(item));
  } else if (
    isCreature(target) ||
    isPlaceable(target) ||
    isStore(target)
  ) {
    target.addItem(item);
  } else if (
    isItem(target) &&
    target.baseItem?.container
  ) {
    target.addItem(item);
  } else {
    return false;
  }

  if (options.displayStatus && isPartyCreature(target)) {
    showGiveTakeStatus(options.statusId ?? UPDATE_STATUS_ITEM_GIVEN, item.getName?.() ?? '', bagUsedBy(target));
  }
  if (held) notifyModuleItemAcquired(held, target);
  return true;
}

/** The module's scripts run once the hand-over is done, so queue them. */
function queueModuleItemEvent(eventType: SignalEventType, item: Item, holder?: GameObject){
  const mod = GameState.module;
  if(!mod?.addEvent || !mod.timeManager) return;
  const event = new GameState.GameEventFactory.EventSignalEvent();
  event.signalModule = true;
  event.eventType = eventType;
  event.objects = holder ? [item, holder] : [item];
  event.setCaller(item);
  event.setObject(mod.area);
  event.setDay(mod.timeManager.pauseDay);
  event.setTime(mod.timeManager.pauseTime);
  mod.addEvent(event);
}

/**
 * Module OnAcquireItem: fires whenever a creature comes to hold an item,
 * however it got it. GetModuleItemAcquiredFrom answers with that creature,
 * not with whoever had the item before.
 */
export function notifyModuleItemAcquired(item: Item, holder: GameObject){
  if(!isCreature(holder)) return;
  queueModuleItemEvent(SignalEventType.OnAcquireItem, item, holder);
}

/** Module OnUnAcquireItem: fires whenever a creature stops holding an item. */
export function notifyModuleItemLost(item: Item, holder: GameObject){
  if(!isCreature(holder)) return;
  queueModuleItemEvent(SignalEventType.OnLoseItem, item);
}

/** The equipped slot bit holding item on a creature, or 0. */
function equippedSlotOf(owner: GameObject, item: Item): number {
  if (!isCreature(owner) || typeof (owner as any).getItemInSlot !== "function") {
    return 0;
  }
  for (let i = 0; i < 20; i++) {
    if ((owner as any).getItemInSlot(1 << i) === item) {
      return 1 << i;
    }
  }
  return 0;
}

/**
 * Detach item from current possessor / party inventory before AcquireItem.
 * Credits: RemoveGold for the whole stack, even when only part is handed on. Pazaak: RemovePazaakCard. Else removeItem / InventoryManager.
 */
export function releaseItemFromOwner(
  owner: GameObject,
  item: Item,
  nCount: number = -1,
): Item | undefined {
  if (!owner || !item) {
    return undefined;
  }

  if (isCreditsItem(item)) {
    const amount = nCount > 0 ? nCount : (item.getStackSize?.() ?? 1);
    removeGoldFromOwner(owner, item.getStackSize?.() ?? 1);
    const payload = item.clone?.() ?? item;
    payload.setStackSize?.(amount);
    notifyModuleItemLost(payload, owner);
    return payload;
  }

  if (isPazaakCardItem(item) && isPartyCreature(owner)) {
    removePazaakCardFromParty(item);
  }

  const count = nCount > 0 ? nCount : (item.getStackSize?.() ?? 1);

  // An equipped item leaves its slot (the Tusken Chieftain hands over the
  // gaffi he holds).
  const slot = equippedSlotOf(owner, item);
  if (slot) {
    // Flagged so unequipping does not drop it back into the giver's backpack.
    item.removingFromPossessor = true;
    try {
      (owner as any).unequipSlot(slot);
    } finally {
      item.removingFromPossessor = false;
    }
    notifyModuleItemLost(item, owner);
    return item;
  }

  if (isPartyCreature(owner)) {
    const split = nCount > 0 ? splitItemStack(item, nCount) : item;
    if (split === item) {
      GameState.InventoryManager.removeItem(item, count);
      notifyModuleItemLost(item, owner);
      return item;
    }
    notifyModuleItemLost(split, owner);
    return split;
  }

  if (nCount > 0 && nCount < (item.getStackSize?.() ?? 1)) {
    const split = splitItemStack(item, nCount);
    notifyModuleItemLost(split, owner);
    return split;
  }

  const removed = owner.removeItem(item, count);
  const lost = removed ?? item;
  notifyModuleItemLost(lost, owner);
  return lost;
}

function holds(obj: any, item: Item): boolean {
  if (!obj) {
    return false;
  }
  if (Array.isArray(obj.inventory) && obj.inventory.indexOf(item) >= 0) {
    return true;
  }
  return equippedSlotOf(obj, item) !== 0;
}

/**
 * Whoever holds item right now: its recorded possessor, the party (for the
 * shared inventory), or a creature / placeable / store in the area that has it
 * in its inventory or an equip slot. Undefined for an item lying loose.
 */
export function findItemHolder(item: Item): GameObject | undefined {
  if (!item) {
    return undefined;
  }
  const possessor = (item as any).possessor as GameObject | undefined;
  if (possessor && holds(possessor, item)) {
    return possessor;
  }
  const party = GameState.PartyManager?.party ?? [];
  const carrier = carrierOf(item);
  if (carrier !== undefined) {
    return party.find((member) => member?.id === carrier);
  }
  if (GameState.InventoryManager?.inventory?.indexOf(item) >= 0) {
    return GameState.PartyManager?.Player ?? party[0];
  }
  for (const member of party) {
    if (holds(member, item)) {
      return member;
    }
  }
  const area: any = GameState.module?.area;
  const lists = [area?.creatures, area?.placeables, area?.stores];
  for (const list of lists) {
    for (const obj of (list ?? [])) {
      if (holds(obj, item)) {
        return obj;
      }
    }
  }
  return undefined;
}

/** Does this with a guest's own bag when the creature is a guest's hero. */
function asGuestHero<T>(creature: GameObject, work: () => T): T {
  return isGuestHero(creature) ? withBagOf(creature, work) : work();
}

/** Whether oItem is oHolder's to hand on; the party shares what it carries. */
export function holdsItem(oHolder: GameObject, oItem: Item): boolean {
  const holder = findItemHolder(oItem);
  if (!holder) {
    return false;
  }
  return holder === oHolder || (isPartyCreature(holder) && isPartyCreature(oHolder));
}

/**
 * Instant give (both games): the item leaves whoever holds it (backpack or
 * equip slot) and goes to the target in one step. A target that cannot hold
 * items leaves it where it was.
 */
export function giveItemNow(item: Item, target: GameObject): boolean {
  if (!item || !target) {
    return false;
  }
  const canHold = isCreature(target) || isPlaceable(target) || isStore(target)
    || (isItem(target) && !!target.baseItem?.container);
  if (!canHold || (target as any) === item) {
    return false;
  }
  const holder = findItemHolder(item);
  if (holder === target && !isPartyCreature(target)) {
    return true;
  }
  if (holder && isPartyCreature(holder) && isPartyCreature(target) && !isGuestHero(holder) && !isGuestHero(target)
    && GameState.InventoryManager?.inventory?.indexOf(item) >= 0) {
    return true;
  }
  const moved = holder ? (asGuestHero(holder, () => releaseItemFromOwner(holder, item, -1)) ?? item) : item;
  return asGuestHero(target, () => acquireItem(target, moved));
}
