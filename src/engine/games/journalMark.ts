import type { GUIControl } from "@engine/gui";
import { GameState } from "@engine/runtime/GameState";

/**
 * The journal icon pulses while a quest is new or updated. Its highlighted
 * look, under the cursor or with the journal open, stays steady.
 */
export function pulseJournalMark(icon: GUIControl | undefined){
  pulseMark(icon, () => GameState.JournalManager.HasNewEntries());
}

/** The inventory icon does the same while the party holds an item not looked at yet. */
export function pulseInventoryMark(icon: GUIControl | undefined){
  pulseMark(icon, () => !!GameState.InventoryManager?.getInventory?.()?.some((item) => !!item?.newItem));
}

function pulseMark(icon: GUIControl | undefined, somethingNew: () => boolean){
  if(!icon) return;
  const highlighted = icon.chrome?.material?.uniforms.hovered.value > 0.5;
  icon.setPulsingAlpha(!highlighted && somethingNew(), false, true);
}
