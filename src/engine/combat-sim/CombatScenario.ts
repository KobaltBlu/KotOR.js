/** Where someone stands: at a tagged object or a point, moved by `offset` metres. */
export interface ScenarioSpot {
  /** Tag of a waypoint, creature or other object. */
  at?: string;
  position?: [number, number, number];
  offset?: [number, number];
  /** Degrees from east, as scripts count them. The object's own when left out. */
  facing?: number;
}

export type HeroAbility = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';

export type HeroSlot =
  'head' | 'armor' | 'gloves' | 'righthand' | 'lefthand' | 'leftarm' | 'rightarm' | 'implant' | 'belt';

/** A hero as they would have grown: what is left out is chosen by the game's auto level-up. */
export interface HeroBuild {
  name?: string;
  gender: 'male' | 'female';
  /** Classes in the order they were taken. */
  classes: { class: string; levels: number }[];
  /** Scores at level 1; the class's own when left out. */
  abilities?: Partial<Record<HeroAbility, number>>;
  /** The ability raised every fourth level. */
  raise?: HeroAbility;
  /** Feats and powers by name or number, taken in this order as soon as they can be. */
  feats: (string | number)[];
  powers: (string | number)[];
  /** 0 is dark, 100 is light. */
  alignment?: number;
  /** Item blueprints worn, by slot. */
  equip: Partial<Record<HeroSlot, string>>;
  /** Item blueprints carried, and how many of each. */
  items: Record<string, number>;
}

/**
 * Who plays a hero instead of a person. `fight` only fights and heals. `careful` also
 * answers the foe's moves, and `clumsy` does so late and not every time.
 */
export type HeroDriverKind = 'fight' | 'careful' | 'clumsy';

export interface ScenarioHero extends ScenarioSpot {
  /** The build itself, or the file it is in, from the scenario's folder. */
  build: HeroBuild | string;
  /** Left out, a person plays them. */
  driver?: HeroDriverKind;
}

/** What a hero nobody plays can be told to do: `flank` takes them past the foe, across from the first hero. */
export type HeroOrder = 'attack' | 'flank' | 'stay';

/** A creature to add. Without `at` or `position` it stands by the hero. */
export interface ScenarioFoe extends ScenarioSpot {
  /** Blueprint of the creature to add. */
  template: string;
  hostile: boolean;
  /** It only stands there: its own scripts are left out. */
  still: boolean;
  /** How many of it, and how they stand: beside each other, around the spot, or in rows. */
  count: number;
  arrange: FoeArrangement;
  /** Metres from one to the next; from the middle, in a ring. */
  spacing: number;
}

export type FoeArrangement = 'line' | 'ring' | 'group';

/** A power or a piece of script to play on its own. */
export interface ScenarioCast {
  name?: string;
  /** Tags of who does it and who it is aimed at, "hero" or "hero2". */
  by: string;
  at: string;
  /** A power by name or number. */
  power?: string | number;
  /** Or a script of the fight, and what to call in it. */
  script?: string;
  call?: string;
  /** Metres between the two when it begins. As they stand when left out. */
  apart?: number;
}

/** Something a foe does now and then, told by what can be seen of it, and what a hero does about it. */
export interface ScenarioMove {
  /** Tag of who makes it. Any foe when left out. */
  by?: string;
  /** Row or name in visualeffects.2da: shown on the foe, or a beam from it to the hero it is meant for. */
  visual?: string | number;
  /** Or tag or blueprint of what it puts on the floor. The middle of them all is the middle of the move. */
  marker?: string;
  /** Seconds from the first sign to the end. As long as the sign shows when left out. */
  lasts?: number;
  /**
   * `away`: get out of its reach. `close`: get within it. `stop`: stun the foe, or else get away.
   * `hurt`: stun the foe, or else go on hitting it.
   */
  answer: 'away' | 'close' | 'stop' | 'hurt';
  /** Metres. */
  reach: number;
}

/** What a report holds the fights against. */
export interface ScenarioChecks {
  /** The longest a hero may be unable to act in one go. */
  helplessSeconds?: number;
  /** The longest a foe may do nothing in one go. */
  idleSeconds?: number;
  /** The least and most that a fight takes. */
  fightSeconds?: [number, number];
  /** The least and most percent of fights won, for each way of playing. */
  wins?: Partial<Record<HeroDriverKind, [number, number]>>;
}

/** How the fight stands when it begins. Creatures are named by tag. */
export interface ScenarioStartState {
  place: Record<string, ScenarioSpot>;
  /** Percent of full vitality. */
  health: Record<string, number>;
  /** Script variables on a creature, by index. */
  localBooleans: Record<string, Record<string, boolean>>;
  localNumbers: Record<string, Record<string, number>>;
  /** Story variables. */
  globals: Record<string, boolean | number | string>;
  hostile: string[];
  /** These have their weapon drawn, for a fight that a scene before it would have made ready. */
  armed: string[];
  remove: string[];
}

/** One fight, as a scenario file describes it. */
export interface CombatScenario {
  name?: string;
  game: 'k1' | 'k2';
  module: string;
  /** Script folders laid over the module, from the project's folder. Later ones win. */
  scripts: string[];
  /** The one that is played, and the other player's in a fight for two. */
  heroes: ScenarioHero[];
  foes: ScenarioFoe[];
  start: ScenarioStartState;
  casts: ScenarioCast[];
  /** By name. */
  moves: Record<string, ScenarioMove>;
  checks: ScenarioChecks;
  /** Seconds after which a fight in a report is given up. */
  longest: number;
}
