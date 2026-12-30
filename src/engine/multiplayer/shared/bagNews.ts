import { UIIconTimerType } from "@engine/enums/engine/UIIconTimerType";
import type { SharedBody, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import { StatusUpdate } from "@engine/rules/StatusSummary";
import { GameState } from "@engine/runtime/GameState";

const ICONS = new Map<StatusUpdate, UIIconTimerType>([
  [StatusUpdate.ITEM_RECEIVED, UIIconTimerType.ITEM_RECEIVED],
  [StatusUpdate.ITEM_LOST, UIIconTimerType.ITEM_LOST],
]);

/** On a guest: an icon at once, and a line in the summary that opens once play goes on. */
export function showBagNews({ update, value, name }: SharedBody<SharedEvent.BagNews>): void {
  const { StatusSummaryManager, UINotificationManager } = GameState;
  if(update === StatusUpdate.ITEM_RECEIVED && name) StatusSummaryManager.AddItemReceived(name);
  else StatusSummaryManager.UpdateStatus(update, value);
  const icon = ICONS.get(update);
  if(icon !== undefined) UINotificationManager.EnableUINotificationIconType(icon);
}
