import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";
import { ModuleLoadCoordinator } from "@engine/runtime/ModuleLoadCoordinator";

/** Tells the player the party has to gather (or recover) first. */
const TRANSITION_REFUSED_SCRIPT = 'k_trg_transfail';
/** Pushing on through a doorway asks again every frame; once is enough until the script has begun. */
const REFUSAL_REPEAT_MS = 1000;

let refusedAt = -Infinity;

/**
 * Take a door or trigger to another module, or run the refusal script on the
 * one entering when the party isn't fit to travel.
 */
export function enterModuleTransition(entering: GameObject, moduleName: string, waypoint: string): void {
  if(GameState.loadingModule || GameState.areaTransitionPending) return;
  if(GameState.PartyManager.CanPartyTravel()){
    ModuleLoadCoordinator.LoadModuleWithAreaTransitionFade(moduleName.toLowerCase(), waypoint.toLowerCase(), entering);
    return;
  }
  const now = performance.now();
  if(now - refusedAt < REFUSAL_REPEAT_MS) return;
  refusedAt = now;
  GameState.NWScript.Load(TRANSITION_REFUSED_SCRIPT)?.run(entering);
}
