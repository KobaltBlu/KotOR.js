import type { GUILabel } from "@engine/gui";
import { GameState } from "@engine/runtime/GameState";

/** "Level Up" — the title the ability, skill and feat screens take while levelling up. */
export const TLK_LEVEL_UP = 1071;

/** Each title label's own text from its GUI file. */
const defaultTitles = new WeakMap<GUILabel, string>();

/** Title a character-generation screen "Level Up" while levelling up, and back to its own title otherwise. */
export function applyLevelUpTitle(label: GUILabel | undefined, levelUp: boolean): void {
  if(!label) return;
  if(!defaultTitles.has(label)){
    defaultTitles.set(label, label.getText?.() ?? '');
  }
  const own = defaultTitles.get(label) ?? '';
  label.setText(levelUp ? (GameState.TLKManager.GetStringById(TLK_LEVEL_UP)?.Value || own) : own);
}
