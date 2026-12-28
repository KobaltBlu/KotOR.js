/**
 * @jest-environment node
 *
 * Feats and powers a class recommends: each rank names one row and is tried once.
 */
import { describe, expect, it } from "@jest/globals";
import { takeRecommended, takeRecommendedFeats, type RankedRow } from "@engine/rules/recommendedPicks";

const row = (id: number, rank: number): RankedRow => ({ id, rank });

function taken(rows: RankedRow[], picks: number, lastRank: number, can: (id: number) => boolean = () => true, skip = 0): number[] {
  const out: number[] = [];
  takeRecommended(rows, picks, lastRank, (id) => {
    if(!can(id) || out.includes(id)) return false;
    out.push(id);
    return true;
  }, skip);
  return out;
}

describe("takeRecommended", () => {
  it("takes the first row of a rank and never its twin", () => {
    expect(taken([row(22, 1), row(77, 1), row(5, 2)], 2, 2)).toEqual([22, 5]);
    expect(taken([row(22, 1), row(77, 1), row(5, 2)], 2, 2, (id) => id !== 22)).toEqual([5]);
  });

  it("does not come back to a rank a later pick would have opened", () => {
    const got: number[] = [];
    takeRecommended([row(2, 1), row(1, 2)], 2, 2, (id) => {
      if(id === 2 && !got.includes(1)) return false;
      got.push(id);
      return true;
    });
    expect(got).toEqual([1]);
  });

  it("falls back on an unranked row when no row has the rank", () => {
    const rows = [row(30, 0), row(31, 0), row(32, 0), row(9, 1)];
    expect(taken(rows, 2, 5)).toEqual([9, 31]);
    expect(taken(rows, 2, 5, undefined, 1)).toEqual([9, 32]);
    expect(taken(rows, 9, 9)).toEqual([9, 31, 32]);
  });
});

describe("takeRecommendedFeats", () => {
  it("only looks at feats on the class's list", () => {
    const feat = (rank: number, listed = true, constant = "FEAT") => ({ constant, listed, getRecom: () => rank });
    const feats = [feat(1, false), feat(1, true, "****"), feat(1), null, feat(2)];
    const got: number[] = [];
    takeRecommendedFeats(feats, { isFeatAvailable: (f: any) => f.listed }, 2, (id) => got.push(id) > 0);
    expect(got).toEqual([2, 4]);
  });
});
