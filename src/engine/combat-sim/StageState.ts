import type { GameEffect } from "@engine/effects";
import type { GameEvent } from "@engine/events";
import type { GameObject } from "@engine/module";
import type { Creature } from "@engine/module/creature/Creature";
import type { IEngineGlobals } from "@engine/interface/engine/IEngineGlobals";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { applyLocalJump } from "@engine/actions/ActionJumpToPoint";
import { GameOverManager } from "@engine/managers";
import { resetAIStateMask } from "@engine/module/creature/aiState";
import { isForcePushLocoActive } from "@engine/pathfinding/creatureLoco";
import { clearForcePushLoco, finishForcePushSequence } from "@engine/pathfinding/forcePushLoco";
import { GameState } from "@engine/runtime/GameState";
import { Vector3 } from "@math";

interface CreatureState {
  creature: Creature;
  position: Vector3;
  facing: number;
  /** What full health is worked out from, which a script can change. */
  baseHealth: number;
  health: number;
  force: number;
  booleans: boolean[];
  numbers: Record<string, number>;
  faction: Creature['faction'];
  factionId: number;
  commandable: boolean;
  plot: boolean;
  min1HP: boolean;
  effects: Set<GameEffect>;
}

/** Everything that stands in the area and could have been made since. */
function standing(): GameObject[] {
  const { area } = GameState.module;
  return [...area.creatures, ...area.placeables, ...area.areaOfEffects];
}

/**
 * How creatures and story variables stood at one moment, to put back without
 * loading the module again. Items, doors and creatures that are gone stay as
 * they are.
 */
export class StageState {
  readonly #creatures: CreatureState[];
  readonly #events: Set<GameEvent>;
  /** Those at a place, that nobody carries. */
  readonly #placed: Set<GameEffect>;
  readonly #globals: { entry: { value: unknown }; value: unknown }[];

  private constructor(creatures: readonly Creature[]){
    this.#creatures = creatures.map((creature) => ({
      creature,
      position: new Vector3().copy(creature.position),
      facing: creature.rotation.z,
      baseHealth: creature.hitPoints,
      health: creature.getOwnHP(),
      force: creature.getFP(),
      booleans: [...creature._locals.Booleans],
      numbers: { ...creature._locals.Numbers },
      faction: creature.faction,
      factionId: creature.factionId,
      commandable: !!creature.commandable,
      plot: creature.plot,
      min1HP: creature.min1HP,
      effects: new Set(creature.effects),
    }));
    this.#events = new Set(GameState.module.eventQueue);
    this.#placed = new Set(GameState.module.effects);
    const { Boolean, Number, String } = GameState.GlobalVariableManager.Globals as IEngineGlobals;
    this.#globals = [Boolean, Number, String]
      .flatMap((variables) => [...variables.values()] as { value: unknown }[])
      .map((entry) => ({ entry, value: entry.value }));
  }

  static take(): StageState {
    const party: Creature[] = GameState.PartyManager.party;
    const others = GameState.module.area.creatures.filter((creature) => !party.includes(creature) && !creature.destroyed);
    return new StageState([...party, ...others]);
  }

  /** Puts it all back. `kept` stood there before the last cast; what came later goes. Returns who can't be brought back. */
  restore(kept: ReadonlySet<GameObject>): string[] {
    const { module } = GameState;
    for (const flight of module.area.spellInstances) flight.interrupt();
    module.eventQueue = module.eventQueue.filter((event) => this.#events.has(event));
    for (const object of standing()) {
      if (!kept.has(object)) object.destroy();
    }
    for (const effect of module.effects.slice()) {
      if (!this.#placed.has(effect)) effect.object?.removeEffect?.(effect);
    }
    for (const { entry, value } of this.#globals) entry.value = value;
    const gone: string[] = [];
    for (const state of this.#creatures) {
      if (state.creature.destroyed) gone.push(String(state.creature.getName() || state.creature.getTag()));
      else restoreCreature(state);
    }
    // Everyone is let go of before anyone could be seen as an enemy again.
    GameOverManager.Reset();
    return gone;
  }

  static standing(): Set<GameObject> {
    return new Set(standing());
  }
}

/** Left to itself, someone lying down would get up first, or ease out of the pose they were in. */
function standAtOnce(creature: Creature): void {
  creature.resetAnimationState();
  creature.setAnimationState(ModuleCreatureAnimState.PAUSE);
  if (creature.model) creature.model.animationManager.currentAnimation = undefined;
  creature.primeAnimationPose();
}

function restoreCreature(state: CreatureState): void {
  const { creature, position } = state;
  const came = () => creature.effects.filter((effect) => !state.effects.has(effect));
  for (const effect of came()) creature.removeEffect(effect);
  // A push leaves another effect behind when it goes.
  for (const effect of came()) creature.removeEffect(effect);
  creature.disposeEndingVisuals();
  creature.damageList = [];
  creature.cancelCombat();
  creature.hitPoints = state.baseHealth;
  creature.setHP(state.health);
  creature.setFP(state.force);
  creature._locals.Booleans = [...state.booleans];
  creature._locals.Numbers = { ...state.numbers };
  if (creature.factionId !== state.factionId) {
    creature.faction = state.faction;
    creature.factionId = state.factionId;
    GameState.FactionManager.AddCreatureToFaction(creature);
  }
  creature.commandable = state.commandable;
  creature.plot = state.plot;
  creature.min1HP = state.min1HP;
  resetAIStateMask(creature);
  creature.deathStarted = false;
  creature.deathAnimationPlayed = false;
  creature.getUpAnimationPlayed = false;
  creature.clearCorpseDestroyState();
  if (isForcePushLocoActive(creature)) {
    clearForcePushLoco(creature);
    creature.setComputedPath(undefined);
  }
  finishForcePushSequence(creature);
  applyLocalJump(creature, position.x, position.y, position.z, state.facing);
  standAtOnce(creature);
}
