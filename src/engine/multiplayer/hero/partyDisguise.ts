import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { Creature } from "@engine/module/creature/Creature";
import { GameState } from "@engine/runtime/GameState";

/** What a script dressed them in, such as a space suit; not what comes with something they wear. */
const suitOf = (creature: Creature): GameEffect | undefined =>
  creature.effects.find((effect) => effect.type === GameEffectType.EffectDisguise && effect.getDurationType() !== GameEffectDurationType.EQUIPPED);

/** Scripts suit up only the party they know, so a guest's hero is dressed to match the player. */
export function suitUp(hero: Creature): void {
  const { Player } = GameState.PartyManager;
  const wanted = Player && suitOf(Player);
  const worn = suitOf(hero);
  if(wanted?.getInt(0) === worn?.getInt(0)) return;
  if(worn) hero.removeEffect(worn);
  if(!wanted) return;
  const suit = new GameState.GameEffectFactory.EffectDisguise();
  suit.setInt(0, wanted.getInt(0));
  suit.setDurationType(GameEffectDurationType.PERMANENT);
  hero.addEffect(suit);
}
