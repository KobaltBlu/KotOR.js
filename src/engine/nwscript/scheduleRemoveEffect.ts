import type { EffectLink, GameEffect } from "@engine/effects";
import type { GameObject } from "@engine/module";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameState } from "@engine/runtime/GameState";

/**
 * RemoveEffect for scripts.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file scheduleRemoveEffect.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** The applied effects a script's value stands for: the effect itself, or the copies made of the script's own. */
function appliedFrom(target: GameObject, effect: GameEffect | undefined): GameEffect[] {
  if(!effect) return [];
  if(target.effects.includes(effect)) return [effect];
  if(effect.type === GameEffectType.EffectLink){
    const link = effect as EffectLink;
    return [...appliedFrom(target, link.effect1), ...appliedFrom(target, link.effect2)];
  }
  if(effect.copiedFrom) return [];
  return target.effects.filter((applied) => applied?.copiedFrom === effect);
}

/**
 * The effect and everything linked to it leave the script's effect list at
 * once, but stay in place until the removal event runs. A script can so remove
 * effects while it walks the list without skipping any.
 */
export function scheduleRemoveEffect(target: GameObject, effect: GameEffect): void {
  const seen = new Set<number>();
  for(const applied of appliedFrom(target, effect)){
    if(applied.id){
      if(seen.has(applied.id)) continue;
      seen.add(applied.id);
      for(const linked of target.effects){
        if(linked?.id === applied.id) linked.setIsExposed(false);
      }
    }else{
      applied.setIsExposed(false);
    }

    const event = new GameState.GameEventFactory.EventRemoveEffect();
    event.setObject(target);
    event.setEffect(applied);
    const module = GameState.module;
    if(!module?.timeManager){
      event.execute();
      continue;
    }
    const now = module.timeManager.getFutureTimeFromSeconds(0);
    event.setDay(now.pauseDay);
    event.setTime(now.pauseTime);
    module.addEvent(event);
  }
}
