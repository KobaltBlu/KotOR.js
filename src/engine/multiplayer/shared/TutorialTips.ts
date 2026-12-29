import { EngineMode } from "@engine/enums/engine/EngineMode";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { GameState } from "@engine/runtime/GameState";

/** No table of tutorial messages is this long. */
export const MOST_TIPS = 1024;

/** On the host: the tutorial messages one guest has seen. */
export function tipsTopic(seen: ReadonlySet<number>): SharedTopic {
  const ids = [...seen].sort((a, b) => a - b);
  return { key: 'tips', kind: SharedEvent.SeenTips, mark: ids.join(), encode: () => encodeShared(SharedEvent.SeenTips, { ids }) };
}

/** On a guest: the game came with what the host has seen. */
export function showSeenTips({ ids }: SharedBody<SharedEvent.SeenTips>): void {
  const seen = GameState.TutorialWindowTracker ??= [];
  seen.fill(0);
  for(const id of ids) seen[id] = 1;
}

/** Nothing else has the player's attention. */
function isFree(): boolean {
  return GameState.Mode === EngineMode.INGAME && !GameState.MenuManager.activeModals.length
    && !GameState.CutsceneManager?.active && !GameState.VideoManager.isMoviePlaying();
}

/** On a guest: tutorial messages the host's game brought up, shown one at a time once the player is free. */
export class TipQueue {
  #waiting = new Set<number>();

  add(id: number): void {
    this.#waiting.add(id);
  }

  clear(): void {
    this.#waiting.clear();
  }

  /** Call every frame while the player is in the game. */
  update(): void {
    if(!this.#waiting.size || !isFree()) return;
    const [id] = this.#waiting;
    this.#waiting.delete(id);
    // Leaves out what they have seen, and everything when they have these messages turned off.
    GameState.TutorialManager.showWindow(id);
  }
}
