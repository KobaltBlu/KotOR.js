/** What a guest is told about. Sent as a number: never renumber one. */
export enum ReplicaKind {
  Creature = 1,
  Door = 2,
  Placeable = 3,
}

/** Bits of ObjectState.flags. */
export enum ReplicaFlag {
  Combat = 1 << 0,
  Dead = 1 << 1,
  Stealth = 1 << 2,
  Locked = 1 << 3,
  Destroying = 1 << 4,
  /** The weapons in a creature's hands are switched on: a lightsaber's blade is out. */
  Powered = 1 << 5,
  /** Whatever happens, one point of their health is left. */
  Protected = 1 << 6,
  /** Stunned, held or knocked down: this creature can't do anything. */
  Helpless = 1 << 7,
}

/** Everything about one object that changes as the game runs and that a player can see. */
export interface ObjectState {
  kind: ReplicaKind;
  x: number;
  y: number;
  z: number;
  facing: number;
  hp: number;
  maxHp: number;
  fp: number;
  maxFp: number;
  flags: number;
  /** A creature's or placeable's animation state, or a door's open state. */
  pose: number;
  /** Row of animations.2da by name, for clips no pose number names. */
  clip: string;
  /** Goes up each time a clip starts, so the same clip can play twice in a row. */
  clipSerial: number;
  clipSpeed: number;
  overlay: string;
  overlaySerial: number;
  /** Object id of what a creature is fighting or looking at. */
  target: number;
  /** The side a creature is on. */
  faction: number;
}

export function emptyObjectState(kind: ReplicaKind): ObjectState {
  return {
    kind, x: 0, y: 0, z: 0, facing: 0, hp: 0, maxHp: 0, fp: 0, maxFp: 0, flags: 0, pose: 0,
    clip: '', clipSerial: 0, clipSpeed: 1, overlay: '', overlaySerial: 0, target: 0, faction: 0,
  };
}
