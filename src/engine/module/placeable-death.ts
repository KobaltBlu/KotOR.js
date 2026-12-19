import { ModulePlaceableAnimState } from "@core/enums/module/ModulePlaceableAnimState";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { GameState } from "@engine/runtime/GameState";
import type { Placeable } from "@engine/module/Placeable";

/** Seconds between a placeable's death and its removal from the area. */
export const PLACEABLE_DESTROY_DELAY_SEC = 2;

/**
 * Placeable death: close it for everyone, hold the dead pose, run OnDeath,
 * then destroy it two seconds later. Destroying it drops its inventory into
 * a body bag and takes it (and its walkmesh) out of the area.
 *
 * @file placeable-death.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export function applyPlaceableDeath(placeable: Placeable){
  if(placeable.deathApplied || placeable.destroyed) return;
  placeable.deathApplied = true;

  placeable.clearAllActions?.();
  const menu = GameState.MenuManager?.MenuContainer;
  if(menu?.container === placeable && menu.isVisible?.()){
    menu.close();
  }
  placeable.setAnimationState(ModulePlaceableAnimState.DEAD);

  const onDeath = placeable.scripts[ScriptHook.PlaceableOnDeath];
  if(onDeath){
    onDeath.run(placeable);
  }

  const timeManager = GameState.module?.timeManager;
  if(!timeManager){
    placeable.destroy();
    return;
  }
  const when = timeManager.getFutureTimeFromSeconds(PLACEABLE_DESTROY_DELAY_SEC);
  const event = new GameState.GameEventFactory.EventDestroyObject();
  event.setObject(placeable);
  event.setDay(when.pauseDay);
  event.setTime(when.pauseTime);
  GameState.module.addEvent(event);
}
