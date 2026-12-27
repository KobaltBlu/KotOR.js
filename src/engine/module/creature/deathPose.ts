import { ModuleCreatureAmbientState } from "@core/enums/module/ModuleCreatureAmbientState";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";

type DeathPoseCreature = {
  ambientAnimState: number;
  animationState?: { index: ModuleCreatureAnimState; next?: unknown[] };
};

/** Lying dead. */
export function isCorpsePose(index: ModuleCreatureAnimState | undefined | null): boolean {
  return index === ModuleCreatureAnimState.DEAD ||
    index === ModuleCreatureAnimState.DEAD1 ||
    index === ModuleCreatureAnimState.DEAD_PRONE;
}

/** Lying dead, or falling. */
export function isDeathPose(index: ModuleCreatureAnimState | undefined | null): boolean {
  return isCorpsePose(index) || index === ModuleCreatureAnimState.DIE || index === ModuleCreatureAnimState.DIE1;
}

/** Off its feet already: lying down, thrown back, or caught in a whirlwind. */
export function isOffItsFeet(creature: DeathPoseCreature): boolean {
  switch(creature.animationState?.index){
    case ModuleCreatureAnimState.PRONE:
    case ModuleCreatureAnimState.WHIRLWIND:
    case ModuleCreatureAnimState.KNOCKED_DOWN_LP:
      return true;
  }
  switch(creature.ambientAnimState | 0){
    case ModuleCreatureAmbientState.WHIRLWIND:
    case ModuleCreatureAmbientState.PRONE_FORCE_PUSHED:
    case ModuleCreatureAmbientState.KNOCKDOWN:
      return true;
  }
  return false;
}

/**
 * The pose a creature dies into: one of the two falls at random, or the prone
 * one when it is off its feet. The choice is kept in the ambient state, which
 * is saved with the creature.
 */
export function chooseCorpsePose(creature: DeathPoseCreature, roll = Math.random()): ModuleCreatureAnimState {
  const current = creature.animationState?.index;
  if(!isDeathPose(current)){
    creature.ambientAnimState = isOffItsFeet(creature)
      ? ModuleCreatureAmbientState.PRONE_DEAD
      : roll < 0.5 ? ModuleCreatureAmbientState.DEAD : ModuleCreatureAmbientState.DEAD2;
    return heldCorpsePose(creature);
  }
  creature.ambientAnimState = current === ModuleCreatureAnimState.DEAD_PRONE
    ? ModuleCreatureAmbientState.PRONE_DEAD
    : current === ModuleCreatureAnimState.DEAD1 || current === ModuleCreatureAnimState.DIE1
      ? ModuleCreatureAmbientState.DEAD2
      : ModuleCreatureAmbientState.DEAD;
  return current;
}

/** The corpse pose a dead creature holds. */
export function heldCorpsePose(creature: DeathPoseCreature): ModuleCreatureAnimState {
  switch(creature.ambientAnimState | 0){
    case ModuleCreatureAmbientState.PRONE_DEAD: return ModuleCreatureAnimState.DEAD_PRONE;
    case ModuleCreatureAmbientState.DEAD2: return ModuleCreatureAnimState.DEAD1;
    default: return ModuleCreatureAnimState.DEAD;
  }
}

/** Lie dead at once, without the fall: the creature died a while ago. */
export function holdCorpsePose(creature: DeathPoseCreature & { setAnimationState(pose: ModuleCreatureAnimState): void }): void {
  const pose = heldCorpsePose(creature);
  if(creature.animationState){
    creature.animationState.index = pose;
    creature.animationState.next = undefined;
  }
  creature.setAnimationState(pose);
}

/** The ambient state of a creature that has died. */
export function isDeadAmbient(ambient: number): boolean {
  switch(ambient | 0){
    case ModuleCreatureAmbientState.DEAD:
    case ModuleCreatureAmbientState.DEAD2:
    case ModuleCreatureAmbientState.PRONE_DEAD:
      return true;
  }
  return false;
}

/** Alive again: the corpse pose no longer holds. */
export function releaseCorpsePose(creature: DeathPoseCreature): void {
  if(isDeadAmbient(creature.ambientAnimState)) creature.ambientAnimState = ModuleCreatureAmbientState.IDLE;
}

/**
 * animations.2da rows played in turn to lie dead prone. Someone lying down
 * only goes limp; anyone else is knocked down first. Creatures without the
 * human moves have one pose for lying dead.
 */
export function proneDeathRows(from: ModuleCreatureAnimState | undefined | null, simple: boolean): number[] {
  const lying = from === ModuleCreatureAnimState.PRONE ||
    from === ModuleCreatureAnimState.KNOCKED_DOWN ||
    from === ModuleCreatureAnimState.KNOCKED_DOWN2;
  if(simple) return lying ? [275] : [272, 275];
  return lying ? [374, 375] : [85, 374, 375];
}

/** animations.2da row for getting up from lying dead prone. */
export function proneGetUpRow(simple: boolean): number {
  return simple ? 273 : 86;
}
