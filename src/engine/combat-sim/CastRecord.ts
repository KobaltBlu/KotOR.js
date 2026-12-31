/** Times are game seconds since the cast began; ids are places in the record's own lists. */

/** One engine command a script gave. */
export interface CastCommand {
  id: number;
  at: number;
  piece: number;
  name: string;
  args: string[];
  /** What it answered, for the ones that answer. */
  answer?: string;
  /** Where it is in the script, counted from the first instruction. */
  address: number;
  /** Where the functions it is in were called, the outermost first. */
  from: number[];
  /** The one giving it would not take the order. */
  refused: boolean;
}

/** One stretch of script run in one go: the script itself, or a command it left for later. */
export interface CastPiece {
  id: number;
  at: number;
  script: string;
  /** Who ran it. */
  by: string;
  /** Their object id. */
  caller?: number;
  /** Where the function it is in begins. None when it is only a command left for later. */
  begins?: number;
  /** The wait it came out of. */
  wait?: number;
  /** Begun by something else that was going on. */
  unrelated: boolean;
}

/** A command left for later: after a delay, or for someone's list of actions. */
export interface CastWait {
  id: number;
  command: number;
  at: number;
  /** When a delay is up. */
  due?: number;
  ran?: number;
}

export interface CastEffect {
  id: number;
  /** Id of the creature it is on. Unset at a place. */
  on?: number;
  name: string;
  at: number;
  /** Unset while it lasts. The same as `at` for one that is over at once. */
  until?: number;
  /** The one it was meant for did not take it. */
  refused: boolean;
  /** Unset when no script applied it. */
  command?: number;
  /** What it is, as a GameEffectType. */
  type: number;
  /** What it was made with; what each number means depends on its type. */
  numbers: number[];
  /** How long the script asked for it to last. Infinite for one without an end, unset for one that is over at once. */
  seconds?: number;
  /** Where it was put, for one at a place. */
  place?: CastPoint;
}

export interface CastHit {
  on: number;
  at: number;
  /** Vitality lost; less than nothing when healed. */
  amount: number;
  left: number;
  command?: number;
}

export type CastPoint = [x: number, y: number, z: number];

/** An area a script asked about, and who was in it. */
export interface CastReach {
  command: number;
  at: number;
  /** The outline on the ground, closed. */
  outline: CastPoint[];
  /** Metres. Unset when a distance was read and not compared on the spot. */
  size?: number;
  shape: 'circle' | 'cone' | 'cylinder' | 'square' | 'distance';
  asked: { id?: number; name: string; position: CastPoint; distance: number; inside: boolean }[];
}

export interface CastPhase {
  name: 'conjuring' | 'casting';
  at: number;
  until?: number;
}

export interface CastRecord {
  caster: number;
  target: number;
  people: { id: number; name: string }[];
  phases: CastPhase[];
  pieces: CastPiece[];
  commands: CastCommand[];
  waits: CastWait[];
  effects: CastEffect[];
  hits: CastHit[];
  reaches: CastReach[];
  /** How long it has run. */
  length: number;
  /** Why it ended, once it has. */
  ended?: 'done' | 'stopped' | 'too long';
}

/** What to play. */
export interface CastOrder {
  /** Object ids. */
  by: number;
  at: number;
  /** A row of spells.2da, cast at no cost. */
  power?: number;
  /** Or a compiled script, run by the caster. */
  script?: { name: string; ncs: Uint8Array };
  /** Metres between the two when it begins. As they stand when left out. */
  apart?: number;
  saves: 'roll' | 'pass' | 'fail';
  /** Every roll of the dice comes out average. They are rolled when left out. */
  dice?: 'average';
  /** Everyone's own scripts stay quiet, so only the cast is seen. */
  quiet: boolean;
  /**
   * When it is over. `quiet` is once nothing more happens, `faded` once the last of what it shows has gone too,
   * and `given` as soon as its scripts have given all their commands.
   */
  until?: 'quiet' | 'faded' | 'given';
}
