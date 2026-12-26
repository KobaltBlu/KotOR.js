import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Creature } from "@engine/module/creature/Creature";
import { GameState } from "@engine/runtime/GameState";

/** visualeffects.2da rows by the blood colour in appearance.2da. */
const BLOOD_VISUALS: Readonly<Record<string, number>> = { R: 0x9e, G: 0x9f, Y: 0xa0 };

/** A splash of the creature's own blood, for those who have any. */
export function applyBlood(creature: Creature, creator?: GameObject){
  const visual = BLOOD_VISUALS[String(creature.getAppearance()?.bloodcolr || '').toUpperCase()];
  if(!visual) return;
  const effect = new GameState.GameEffectFactory.EffectVisualEffect();
  if(creator) effect.setCreator(creator);
  effect.setDurationType(GameEffectDurationType.INSTANT);
  effect.setInt(0, visual);
  creature.addEffect(effect, GameEffectDurationType.INSTANT);
}
