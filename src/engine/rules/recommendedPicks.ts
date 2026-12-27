/**
 * How both games spend feat and power picks on the class's recommendations:
 * one pass over the ranks, each rank naming a single row.
 *
 * @file recommendedPicks.ts
 */

export interface RankedRow {
  id: number;
  /** Recommendation rank from the table; 0 or less when the row has none. */
  rank: number;
}

/**
 * The row a rank stands for: the first one that carries it. A rank no row
 * carries stands for an unranked row instead, the nth in table order, or the
 * last one when there are fewer.
 */
function rowForRank(rows: readonly RankedRow[], rank: number, nth: number): RankedRow | undefined {
  const named = rows.find((row) => row.rank === rank);
  if(named) return named;
  const unranked = rows.filter((row) => !(row.rank > 0));
  return unranked[Math.min(nth, unranked.length) - 1];
}

/**
 * Try ranks 1 to `lastRank` in turn until the picks run out. `take` adds the
 * row and says whether it could; a row that couldn't be taken isn't tried
 * again. `skipUnranked` is how many unranked rows are passed over when one
 * stands in for a missing rank.
 */
export function takeRecommended(
  rows: readonly RankedRow[],
  picks: number,
  lastRank: number,
  take: (id: number) => boolean,
  skipUnranked = 0,
): void {
  let left = picks;
  for(let rank = 1; rank <= lastRank && left > 0; rank++){
    const row = rowForRank(rows, rank, rank + skipUnranked);
    if(row && take(row.id)) left--;
  }
}

interface FeatRow {
  constant?: string;
  getRecom?: (cls: any) => number;
}

/** Spend feat picks on the feats recommended to a class. */
export function takeRecommendedFeats(
  feats: readonly (FeatRow | null | undefined)[],
  cls: { isFeatAvailable?: (feat: any) => boolean },
  picks: number,
  take: (id: number) => boolean,
): void {
  const rows: RankedRow[] = [];
  feats.forEach((feat, id) => {
    if(!feat || feat.constant == '****') return;
    if(cls.isFeatAvailable && !cls.isFeatAvailable(feat)) return;
    rows.push({ id, rank: Number(feat.getRecom?.(cls)) || 0 });
  });
  takeRecommended(rows, picks, feats.length, take, 1);
}
