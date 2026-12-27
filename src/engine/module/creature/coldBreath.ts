import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { Creature } from "@engine/module/creature/Creature";
import { GameState } from "@engine/runtime/GameState";

/** visualeffects.2da row of the breath that shows in cold air. */
const BREATH_VISUAL = 7003;
const COLD_MODULE = "261tel";
const RACE_DROID = 5;

/** TSL: everyone but droids has visible breath on the polar plateau of Telos, and nowhere else. */
export function updateColdBreath(creature: Creature): void {
  if(GameState.GameKey !== GameEngineType.TSL || creature.getRace() === RACE_DROID) return;
  const breath = creature.effects?.find((effect) =>
    effect?.type === GameEffectType.EffectVisualEffect && effect.getInt(0) === BREATH_VISUAL);
  const cold = GameState.module?.filename?.toLowerCase() === COLD_MODULE;
  if(cold === !!breath) return;
  if(breath){
    creature.removeEffect(breath);
    return;
  }
  const effect = new GameState.GameEffectFactory.EffectVisualEffect();
  effect.setCreator(creature);
  effect.setDurationType(GameEffectDurationType.PERMANENT);
  effect.setInt(0, BREATH_VISUAL);
  creature.addEffect(effect, GameEffectDurationType.PERMANENT);
}
