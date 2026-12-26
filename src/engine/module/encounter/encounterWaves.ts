/**
 * Which creatures an encounter sends out. The two games use different rules:
 * K1 spends a point budget worked out from the strength of the group that set
 * it off, TSL picks a number between the recommended and maximum counts.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file encounterWaves.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Creature table entry. Tables are kept sorted by rating, highest first. */
export interface WaveCandidate {
  resref: string;
  cr: number;
  singleSpawn: number;
  guaranteedCount?: number;
  /** K1: already sent out since the encounter was last cleared. */
  spawnedOnce?: boolean;
}

export interface WavePick {
  resref: string;
  cr: number;
}

export interface K1WaveInput {
  creatures: WaveCandidate[];
  /** Points gathered so far. */
  points: number;
  /** Points tied up in creatures already out. */
  pointsInUse: number;
  recCreatures: number;
  maxCreatures: number;
  numberSpawned: number;
  /** `min` column of fractionalcr.2da. */
  fractionalMins?: number[];
}

type Rand = () => number;

const FRACTIONAL_MINS = [0.4, 0.3, 0.2, 0.15];
const HIGHEST_TABLED_CR = 50;

const pick = (rand: Rand, count: number): number => Math.min(count - 1, Math.floor(rand() * count));

/**
 * Points for a challenge rating: 1.5 to the power of the rating. Ratings from
 * 1 to 50 drop their fraction, ratings between 0 and 1 use a five step ladder,
 * and negative ratings are worth a fraction of a point.
 */
export function pointsFromChallengeRating(challengeRating: number, fractionalMins?: number[]): number {
  const cr = Number(challengeRating);
  if(!Number.isFinite(cr)) return 0;

  if(cr > 0 && cr < 1){
    const mins = fractionalMins?.length ? fractionalMins : FRACTIONAL_MINS;
    for(let step = 0; step < 4; step++){
      if(mins[step] <= Math.fround(cr)) return Math.pow(1.5, -step);
    }
    return Math.pow(1.5, -4);
  }

  if(cr >= 0 && cr <= HIGHEST_TABLED_CR) return Math.pow(1.5, Math.trunc(cr));
  return Math.pow(1.5, cr);
}

/** Highest rating first; entries with the same rating keep their order. */
export function sortByChallengeRating<T extends { cr: number }>(creatures: T[]): T[] {
  return creatures.sort((a, b) => b.cr - a.cr);
}

/** Points of the cheapest creature, or 0 for an empty table. */
export function cheapestPoints(creatures: WaveCandidate[], fractionalMins?: number[]): number {
  const last = creatures[creatures.length - 1];
  return last ? pointsFromChallengeRating(last.cr, fractionalMins) : 0;
}

/** Works down the table from the strongest creature, spending the budget. */
function spendBudget(input: K1WaveInput, wave: WavePick[], rand: Rand){
  const { creatures, fractionalMins } = input;
  const worth = (c: { cr: number }) => pointsFromChallengeRating(c.cr, fractionalMins);
  const room = input.maxCreatures - input.numberSpawned;

  let budget = input.points - input.pointsInUse;
  // The 10% leeway keeps its starting size as the budget is spent.
  const leeway = budget * 0.1;

  for(let i = 0; i < creatures.length; i++){
    if(wave.length >= room || budget <= 0) return;

    const creature = creatures[i];
    // One-off creatures always come along, and cost nothing.
    if(creature.singleSpawn && !creature.spawnedOnce){
      wave.push({ resref: creature.resref, cr: creature.cr });
      continue;
    }
    if(!creature.cr || worth(creature) > budget + leeway) continue;

    if(creatures[i + 1]?.cr === creature.cr){
      // Several creatures share this rating: draw from them at random.
      const first = i;
      let last = i;
      let singles = 1;
      while(creatures[last + 1]?.cr === creature.cr){
        last++;
        if(creatures[last].singleSpawn) singles++;
      }
      const count = last - first + 1;
      const tried = new Set<number>();
      while(wave.length < room){
        const index = first + pick(rand, count);
        const drawn = creatures[index];
        if(!drawn.singleSpawn || !drawn.spawnedOnce){
          wave.push({ resref: drawn.resref, cr: drawn.cr });
          drawn.spawnedOnce = true;
          budget -= worth(drawn);
        }
        tried.add(index);
        if((singles === count && tried.size === count) || budget + leeway < worth(drawn)) break;
      }
      i = last;
      continue;
    }

    if(creature.singleSpawn) continue;
    do {
      wave.push({ resref: creature.resref, cr: creature.cr });
      budget -= worth(creature);
    } while(wave.length < room && worth(creature) <= budget + leeway);
  }
}

/** Swaps one creature of a short wave for cheaper ones worth as much. */
function splitCreature(input: K1WaveInput, wave: WavePick[], index: number, cheapest: number){
  const { creatures, fractionalMins } = input;
  const worth = (c: { cr: number }) => pointsFromChallengeRating(c.cr, fractionalMins);

  let remaining = worth(wave[index]);
  if(remaining === cheapest) return;
  wave.splice(index, 1);

  const below = remaining - 0.001;
  for(const creature of creatures){
    if(input.recCreatures - input.numberSpawned < wave.length) return;
    const cost = worth(creature);
    while(cost <= remaining){
      if(cost > below || wave.length >= input.maxCreatures) break;
      if(creature.singleSpawn && creature.spawnedOnce) break;
      wave.push({ resref: creature.resref, cr: creature.cr });
      creature.spawnedOnce = true;
      remaining -= cost;
    }
  }
}

/** Fills the wave up to the recommended count, cheapest creatures first. */
function padWave(input: K1WaveInput, wave: WavePick[], rand: Rand){
  const { creatures, fractionalMins } = input;
  const worth = (c: { cr: number }) => pointsFromChallengeRating(c.cr, fractionalMins);
  const wanted = input.recCreatures - input.numberSpawned;

  let level = 0;
  while(wave.length < wanted){
    let next = creatures.length - 1;
    while(next >= 0){
      const creature = creatures[next];
      if(level < worth(creature) && (!creature.singleSpawn || !creature.spawnedOnce)) break;
      next--;
    }
    if(next < 0) return;
    level = worth(creatures[next]);

    const band = creatures.filter((creature) => worth(creature) === level);
    const onlySingles = band.every((creature) => creature.singleSpawn);
    const tried = new Set<WaveCandidate>();
    while(wave.length < wanted){
      const drawn = band[pick(rand, band.length)];
      if(!drawn.singleSpawn || !drawn.spawnedOnce){
        wave.push({ resref: drawn.resref, cr: drawn.cr });
        drawn.spawnedOnce = true;
      }
      tried.add(drawn);
      if(onlySingles && tried.size === band.length) break;
    }
  }
}

/** K1: a wave bought with points, topped up to the recommended count. */
export function buildK1Wave(input: K1WaveInput, rand: Rand = Math.random): WavePick[] {
  const wave: WavePick[] = [];
  const wanted = input.recCreatures - input.numberSpawned;
  const cheapest = cheapestPoints(input.creatures, input.fractionalMins);

  spendBudget(input, wave, rand);

  if(wave.length < wanted && cheapest < input.points){
    for(let index = wave.length - 1; index >= 0 && wave.length < wanted; index--){
      splitCreature(input, wave, index, cheapest);
    }
  }

  padWave(input, wave, rand);
  return wave;
}

/**
 * TSL: a random size between the recommended and maximum counts. One-off
 * creatures come first, then the guaranteed number of each of the others, and
 * the rest is drawn from the creatures that are not one-off.
 */
export function buildTSLWave(
  creatures: WaveCandidate[],
  recCreatures: number,
  maxCreatures: number,
  rand: Rand = Math.random
): WavePick[] {
  const wave: WavePick[] = [];
  const size = recCreatures + pick(rand, Math.max(1, maxCreatures - recCreatures + 1));
  const add = (creature: WaveCandidate) => wave.push({ resref: creature.resref, cr: creature.cr });

  const repeatable = creatures.filter((creature) => !creature.singleSpawn);
  for(const creature of creatures){
    if(wave.length >= size) return wave;
    if(creature.singleSpawn) add(creature);
  }
  for(const creature of repeatable){
    for(let i = 0; i < (creature.guaranteedCount || 0); i++){
      if(wave.length >= size) return wave;
      add(creature);
    }
  }
  while(repeatable.length && wave.length < size){
    add(repeatable[pick(rand, repeatable.length)]);
  }
  return wave;
}
