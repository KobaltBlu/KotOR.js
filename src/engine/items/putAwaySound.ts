import { GameState } from "@engine/runtime/GameState";
import type { Item } from "@engine/module/Item";
import type { GameObject } from "@engine/module/game-object/GameObject";

/** baseitems.2da itemtype of armour and clothing, which goes by its material instead of the table. */
const FIRST_ARMOR_TYPE = 31;
const LAST_ARMOR_TYPE = 38;

/**
 * The sound of an item being put away, heard only for the character the player
 * controls. Of the sounds inventorysnds.2da names, the games ship just the one
 * for pistols; everything else is put away in silence.
 *
 * @file putAwaySound.ts
 */
export function playPutAwaySound(owner: GameObject, item: Item | undefined): void {
  if(!item || owner !== GameState.PartyManager.getCurrentPlayer()) return;
  const itemType = item.baseItem?.itemType ?? -1;
  if(itemType >= FIRST_ARMOR_TYPE && itemType <= LAST_ARMOR_TYPE) return;
  const row = GameState.TwoDAManager.datatables.get('inventorysnds')?.rows[item.baseItem?.invSoundType ?? -1];
  const sound = String(row?.inventorysound ?? '').trim();
  if(!sound || sound.startsWith('***')) return;
  GameState.guiAudioEmitter?.playSoundFireAndForget?.(sound);
}
