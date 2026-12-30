import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import type { Item } from "@engine/module/Item";
import {
  bagUsedBy,
  findItemHolder,
  isPartyCreature,
  showGiveTakeStatus,
  UPDATE_STATUS_ITEM_GIVEN,
  UPDATE_STATUS_ITEM_TAKEN,
} from "@engine/actions/itemTransfer";

const TLK_ACQUIRED_ITEM = 1449;
const TLK_LOST_ITEM = 1450;

/**
 * A script sets how many are in a stack, from one up to the base item's limit.
 * A change is announced as items gained or lost: K1 does so whoever holds the
 * stack, TSL only for the party.
 */
export function resizeItemStack(item: Item, size: number): void {
  const before = item.getStackSize();
  const after = Math.max(1, Math.min(size | 0, item.baseItem?.stacking ?? 1));
  if(after === before) return;
  item.setStackSize(after);

  const gained = after > before;
  const tsl = GameState.GameKey === GameEngineType.TSL;
  const holder = findItemHolder(item);
  if(tsl && !isPartyCreature(holder)) return;

  const name = item.getName();
  if(holder && holder === GameState.PartyManager.Player){
    GameState.FeedbackMessageManager?.AddStrRef(gained ? TLK_ACQUIRED_ITEM : TLK_LOST_ITEM, [name]);
  }
  showGiveTakeStatus(gained ? UPDATE_STATUS_ITEM_GIVEN : UPDATE_STATUS_ITEM_TAKEN, tsl ? name : undefined, isPartyCreature(holder) ? bagUsedBy(holder) : undefined);
}
