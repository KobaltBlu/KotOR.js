import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { withBag } from "@engine/multiplayer/bags/guestBags";
import type { GuestHero } from "@engine/multiplayer/hero/guestHeroes";
import { areaName, PRISON_AREA, PRISON_LOCKER } from "@engine/multiplayer/hero/ownLocker";
import { GameState } from "@engine/runtime/GameState";

/** Set once whoever got away has opened the cells. */
const RESCUED = 'LEV_RESCUE';

const SLOTS = Object.values(ModuleCreatureArmorSlot).filter((slot): slot is ModuleCreatureArmorSlot => typeof slot === 'number');

/** A companion plays the main character's part for a while. The guests' heroes are wherever the main character is, out of the game. */
export function isStandInLeading(): boolean {
  return (GameState.PartyManager.SwitchedPlayerNPC ?? -1) >= 0;
}

function isCaptured(): boolean {
  return GameState.GameKey !== GameEngineType.TSL && areaName() === PRISON_AREA && !GameState.GlobalVariableManager.GetGlobalBoolean(RESCUED);
}

/** The heroes are locked up like the player, and all they have goes into the same locker, kept apart for each. */
export function lockUp(hero: GuestHero): void {
  const { live } = hero;
  if(!live || hero.lockers.some((locker) => locker.area === PRISON_AREA) || !isCaptured()) return;
  withBag(hero.bag, () => {
    for(const slot of SLOTS) if(live.GetItemInSlot(slot)) live.unequipSlot(slot, false);
  });
  void live.loadModel();
  hero.lockers.push({ area: PRISON_AREA, tag: PRISON_LOCKER, things: hero.bag.splice(0) });
}
