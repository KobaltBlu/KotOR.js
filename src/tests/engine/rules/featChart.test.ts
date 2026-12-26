import { describe, expect, it } from "@jest/globals";
import { buildFeatChart } from "@engine/rules/featChart";

function feat(o: any = {}): any {
  return { constant: 'FEAT', prereqFeat1: -1, prereqFeat2: -1, list: 1, ...o };
}
const cls: any = { isFeatAvailable: (f: any) => f.list !== 4, getFeatStatus: (f: any) => f.list };

function rows(feats: any[], o: any = {}) {
  return buildFeatChart(feats, {
    cls, tag: o.tag ?? '', hasFeat: (id) => (o.owned ?? []).includes(id), bonusPicksOnly: !!o.bonus, isTSL: !!o.isTSL,
  }).map((row) => [0, 1, 2].map((i) => (row[i] ? feats.indexOf(row[i]) : -1)));
}

describe("feat selection chart", () => {
  it("lists the rows in table order with the feats that build on each", () => {
    const feats = [
      feat({ prereqFeat1: 3, prereqFeat2: 1 }), feat({ prereqFeat1: 3 }), feat({ toolsCategories: 9 }), feat({ toolsCategories: 1 }),
    ];
    expect(rows(feats)).toEqual([[2, -1, -1], [3, 1, 0]]);
  });

  it("leaves out feats the class can never take, unless owned", () => {
    const feats = [feat(), feat({ prereqFeat1: 0, list: 4 }), feat({ list: 4 }), feat({ list: 3 })];
    expect(rows(feats)).toEqual([[0, -1, -1]]);
    expect(rows(feats, { owned: [1, 3] })).toEqual([[0, 1, -1], [3, -1, -1]]);
  });

  it("links a feat by its first requirement only", () => {
    const feats = [feat(), feat(), feat({ prereqFeat1: 0, prereqFeat2: 1 })];
    expect(rows(feats)).toEqual([[0, -1, 2], [1, -1, -1]]);
  });

  it("shows the bonus list when only bonus picks are being made", () => {
    const feats = [feat({ list: 0 }), feat({ list: 1 }), feat({ list: 2 })];
    expect(rows(feats).map((r) => r[0])).toEqual([0, 1]);
    expect(rows(feats, { bonus: true }).map((r) => r[0])).toEqual([1, 2]);
  });

  it("shows a TSL companion's own feats and hides those they are barred from", () => {
    const feats = [feat({ list: 4, atton: 5 }), feat({ kreia: 255 }), feat({ prereqFeat1: 0, list: 4 })];
    expect(rows(feats, { isTSL: true, tag: 'atton', owned: [0] })).toEqual([[0, 2, -1], [1, -1, -1]]);
    expect(rows(feats, { isTSL: true, tag: 'kreia' })).toEqual([]);
  });
});
