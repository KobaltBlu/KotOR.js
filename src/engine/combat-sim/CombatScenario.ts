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

export interface ScenarioHero extends ScenarioSpot {
  /** The build itself, or the file it is in, from the scenario's folder. */
  build: HeroBuild | string;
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
}
