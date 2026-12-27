import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { EngineState } from "@engine/enums/engine";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";

import { isCreature } from "@engine/module/guards/isCreature";

/**
 * EffectTimeStop — onApply / onRemove.
 *
 * K1 has no NWScript EffectTimeStop (unused by stock scripts), but handlers
 * exist: pause bit + exclusion list so the host keeps updating while others freeze.
 *
 * @file EffectTimeStop.ts
 */
export class EffectTimeStop extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectTimeStop;
  }

  onApply(){
    if(this.applied)
      return;

    if(!isCreature(this.object)){
      return;
    }
    const creature = this.object as Creature;

    // Time already stands still: the creature's own Time Stop starts its length
    // over with the new one's, which is then dropped. Without one of its own it
    // keeps the new one, and who is held stays as it was.
    if(GameState.timeStopActive){
      const existing = (creature.effects || []).find(
        e => e?.applied && e.type === GameEffectType.EffectTimeStop && e !== this
      );
      if(!existing){
        super.onApply();
        return;
      }
      if(this.duration > 0){
        existing.setDuration(this.duration);
        const end = GameState.module?.timeManager?.getFutureTimeFromSeconds(this.duration);
        if(end){
          existing.setExpireDay(end.pauseDay);
          existing.setExpireTime(end.pauseTime);
        }
      }
      this.refuse();
      return;
    }

    super.onApply();
    if(!GameState.timeStopExclusions){
      GameState.timeStopExclusions = new Set<number>();
    }
    GameState.timeStopExclusions.add(creature.id);
    GameState.timeStopActive = true;
    GameState.timeStopPausedByEffect = true;
    GameState.State = EngineState.PAUSED;
  }

  onRemove(){
    super.onRemove();
    if(isCreature(this.object)){
      GameState.timeStopExclusions?.delete((this.object as Creature).id);
    }
    // TogglePauseState(1) + RemoveFromExclusionList
    if(GameState.timeStopPausedByEffect){
      GameState.State = EngineState.RUNNING;
      GameState.timeStopPausedByEffect = false;
    }
    GameState.timeStopActive = false;
    GameState.timeStopExclusions?.clear();
  }
}

/** True if this creature should keep acting under TimeStop (exclusion list). */
export function isTimeStopExcluded(creature: Creature): boolean {
  if(!GameState.timeStopActive) return false;
  return !!GameState.timeStopExclusions?.has(creature.id)
    || !!creature.hasEffect?.(GameEffectType.EffectTimeStop);
}
