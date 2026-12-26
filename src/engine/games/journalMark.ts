import type { GUIControl } from "@engine/gui";
import { GameState } from "@engine/runtime/GameState";

/**
 * The journal icon pulses while a quest is new or updated. Its highlighted
 * look, under the cursor or with the journal open, stays steady.
 */
export function pulseJournalMark(icon: GUIControl | undefined){
  if(!icon) return;
  const highlighted = icon.chrome?.material?.uniforms.hovered.value > 0.5;
  icon.setPulsingAlpha(!highlighted && GameState.JournalManager.HasNewEntries(), false, true);
}
