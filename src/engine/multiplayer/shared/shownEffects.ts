import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { Creature } from "@engine/module/creature/Creature";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { GameState } from "@engine/runtime/GameState";

type ShownEffect = SharedBody<SharedEvent.Effects>['effects'][number];

const MOST_EFFECTS = 256;

/** Those the game only looks up when it works out a number, so having them in the list is all it takes. */
const LOOKED_UP: ReadonlyMap<GameEffectType, () => new () => GameEffect> = new Map<GameEffectType, () => new () => GameEffect>([
  [GameEffectType.EffectAbilityIncrease, () => GameState.GameEffectFactory.EffectAbilityIncrease],
  [GameEffectType.EffectAbilityDecrease, () => GameState.GameEffectFactory.EffectAbilityDecrease],
  [GameEffectType.EffectACIncrease, () => GameState.GameEffectFactory.EffectACIncrease],
  [GameEffectType.EffectACDecrease, () => GameState.GameEffectFactory.EffectACDecrease],
  [GameEffectType.EffectAttackIncrease, () => GameState.GameEffectFactory.EffectAttackIncrease],
  [GameEffectType.EffectAttackDecrease, () => GameState.GameEffectFactory.EffectAttackDecrease],
  [GameEffectType.EffectDamageIncrease, () => GameState.GameEffectFactory.EffectDamageIncrease],
  [GameEffectType.EffectDamageDecrease, () => GameState.GameEffectFactory.EffectDamageDecrease],
  [GameEffectType.EffectSavingThrowIncrease, () => GameState.GameEffectFactory.EffectSavingThrowIncrease],
  [GameEffectType.EffectSavingThrowDecrease, () => GameState.GameEffectFactory.EffectSavingThrowDecrease],
  [GameEffectType.EffectSkillIncrease, () => GameState.GameEffectFactory.EffectSkillIncrease],
  [GameEffectType.EffectSkillDecrease, () => GameState.GameEffectFactory.EffectSkillDecrease],
  [GameEffectType.EffectForceResistanceIncrease, () => GameState.GameEffectFactory.EffectForceResistanceIncrease],
  [GameEffectType.EffectForceResistanceDecrease, () => GameState.GameEffectFactory.EffectForceResistanceDecrease],
]);

/** The icon by the portrait, which TSL also lists by name in the messages. */
const ICON = GameEffectType.EffectIcon;

/** Worn items bring their own on every machine, as they are put on there too. */
const isShown = (effect: GameEffect): boolean =>
  (LOOKED_UP.has(effect.type) || effect.type === ICON) && effect.getDurationType() !== GameEffectDurationType.EQUIPPED;

const describe = (effect: GameEffect): ShownEffect => ({
  id: effect.id >>> 0, type: effect.type, spell: effect.getSpellId() | 0,
  numbers: Array.from({ length: 8 }, (_, i) => effect.getInt(i) | 0),
});

const markOf = ({ id, type, numbers }: ShownEffect): string => `${id}:${type}:${numbers.join('.')}`;

/** On the host: what raises or lowers a party member's numbers for now. */
export function effectsTopic(creature: Creature): SharedTopic {
  const effects = creature.effects.filter((e) => e && isShown(e)).slice(0, MOST_EFFECTS).map(describe);
  return {
    key: `effects:${creature.id}`,
    kind: SharedEvent.Effects,
    mark: effects.map(markOf).join(),
    encode: () => encodeShared(SharedEvent.Effects, { creature: creature.id, effects }),
  };
}

function make({ id, type, spell, numbers }: ShownEffect): GameEffect | undefined {
  const kind = type === ICON ? GameState.GameEffectFactory.EffectIcon : LOOKED_UP.get(type)?.();
  if(!kind) return undefined;
  const effect = new kind();
  effect.setId(id);
  effect.setSpellId(spell);
  effect.setIntList([...numbers]);
  // The host says when it goes.
  effect.setDurationType(GameEffectDurationType.PERMANENT);
  return effect;
}

/** On a guest: gives a party member the same ones. */
export function showEffects(creature: Creature, effects: readonly ShownEffect[]): void {
  const [hp, fp] = [creature.getHP(), creature.getFP()];
  const missing = effects.slice();
  for(const effect of creature.effects.slice()){
    if(!effect || !isShown(effect)) continue;
    const mark = markOf(describe(effect));
    const at = missing.findIndex((wanted) => markOf(wanted) === mark);
    if(at >= 0) missing.splice(at, 1);
    else creature.removeEffect(effect);
  }
  for(const wanted of missing){
    const effect = make(wanted);
    if(!effect) continue;
    if(effect.type === ICON){
      creature.addEffect(effect, GameEffectDurationType.PERMANENT);
      continue;
    }
    effect.initialize();
    effect.setAttachedObject(creature);
    effect.applied = true;
    creature.effects.push(effect);
  }
  // What they have left is the host's word; only the most they can have has changed.
  if(creature.getHP() !== hp) creature.setHP(hp);
  if(creature.getFP() !== fp) creature.setFP(fp);
}
