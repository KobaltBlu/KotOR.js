import type { HeroDriverKind } from "@engine/combat-sim/CombatScenario";

/** `talk`: a conversation came between. `left`: the heroes were taken elsewhere. */
export type FightOutcome = 'won' | 'lost' | 'too long' | 'talk' | 'left';

export interface FightHero {
  name: string;
  /** Percent of full health at the end. */
  health: number;
  /** Fell at least once. */
  fell: boolean;
  /** Health lost to each move, script and to plain attacks. */
  lostTo: Record<string, number>;
  /** The longest they could do nothing in one go, in seconds. */
  helpless: number;
}

export interface FightFoe {
  name: string;
  tag: string;
  health: number;
  /** The longest it did nothing in one go while it could have, in seconds. */
  idle: number;
}

export interface FightMove {
  times: number;
  /** How many of those hurt someone. */
  hits: number;
}

/** What came of one fight. */
export interface FightResult {
  seed: number;
  outcome: FightOutcome;
  /** How long it took, in game seconds. */
  seconds: number;
  heroes: FightHero[];
  foes: FightFoe[];
  moves: Record<string, FightMove>;
}

/** Fights that differ only in their seed. */
export interface FightGroup {
  heroes: number;
  /** Who played the heroes. */
  driver: HeroDriverKind;
  fights: FightResult[];
}

export interface FightCheck {
  /** What was asked for. */
  text: string;
  passed: boolean;
  /** What was found. */
  found: string;
}

export interface FightReport {
  name: string;
  seed: number;
  groups: FightGroup[];
  checks: FightCheck[];
  /** What the scenario asked for and could not have. */
  notes: string[];
  /** Stopped before every fight was fought. */
  isCut: boolean;
}

/** A group in a few numbers. */
export interface GroupSummary {
  won: number;
  lost: number;
  /** Neither, for whatever reason. */
  other: number;
  /** Percent won. */
  wins: number;
  seconds: number;
  /** Percent of their full health that a hero has left, on average. */
  health: number;
  /** Health one hero loses in a fight, on average, by what took it. */
  lostTo: Record<string, number>;
  /** Of each move, how many times in a fight and how many percent of them hurt someone. */
  moves: Record<string, { times: number; hits: number }>;
}

const mean = (values: readonly number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

export function summarise({ fights }: FightGroup): GroupSummary {
  const count = (...outcomes: FightOutcome[]) => fights.filter(({ outcome }) => outcomes.includes(outcome)).length;
  const heroes = fights.flatMap((fight) => fight.heroes);
  const won = count('won');
  const lost = count('lost');
  const names = <T,>(all: Record<string, T>[]) => [...new Set(all.flatMap((each) => Object.keys(each)))];
  const lostTo = names(heroes.map((hero) => hero.lostTo)).map((name): [string, number] => [name, mean(heroes.map((hero) => hero.lostTo[name] ?? 0))]);
  const moves = names(fights.map((fight) => fight.moves)).map((name): [string, { times: number; hits: number }] => {
    const times = fights.reduce((sum, fight) => sum + (fight.moves[name]?.times ?? 0), 0);
    const hits = fights.reduce((sum, fight) => sum + (fight.moves[name]?.hits ?? 0), 0);
    return [name, { times: times / fights.length, hits: times ? hits * 100 / times : 0 }];
  });
  return {
    won, lost,
    other: fights.length - won - lost,
    wins: fights.length ? won * 100 / fights.length : 0,
    seconds: mean(fights.map((fight) => fight.seconds)),
    health: mean(heroes.map((hero) => hero.health)),
    lostTo: Object.fromEntries(lostTo.sort(([, a], [, b]) => b - a)),
    moves: Object.fromEntries(moves),
  };
}
