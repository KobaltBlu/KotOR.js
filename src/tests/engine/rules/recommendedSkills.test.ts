import { describe, expect, it } from "@jest/globals";
import { GameEngineType } from "@core/enums/engine";
import {
  getMaxSkillRank,
  getRecommendedSkill,
  getSkillPointCost,
  isClassSkill,
  isSkillBlockedForCreature,
  spendRecommendedSkillPoints,
} from "@engine/rules/skillPoints";
import { autoSpendSkillPoints, createEmptyDraft, useClassLevelForAutoLevelUp } from "@engine/rules/levelUp";

// Soldier and Guardian columns of the shipped skills.2da: [class skill, recommended place]
const SOL: [number, number][] = [[0, 6], [1, 3], [0, 7], [1, 2], [0, 8], [0, 5], [0, 4], [1, 1]];
const JGD: [number, number][] = [[0, 5], [0, 4], [0, 8], [1, 3], [1, 2], [0, 7], [0, 6], [1, 1]];

function makeSkills(ranks: number[] = []): any[] {
  return SOL.map((sol, i) => ({
    rank: ranks[i] ?? 0,
    npcCanUse: i !== 4,
    droidCanUse: i !== 2 && i !== 4 && i !== 7,
    canAllClassesUse: () => true,
    classData: new Map([
      ['SOL', { isClassSkill: !!sol[0], recommendedLevel: sol[1] }],
      ['JGD', { isClassSkill: !!JGD[i][0], recommendedLevel: JGD[i][1] }],
    ]),
  }));
}

function make(o: any = {}): any {
  return {
    classes: o.classes ?? [{ id: 0, skillstable: 'SOL', skillpointbase: 1, level: 1, primaryabil: 'con' }],
    skills: makeSkills(o.ranks), race: o.race ?? 6, int: 10, skillPoints: 0,
    getTag: () => o.tag ?? '', getHasFeat: (id: number) => (o.feats ?? []).includes(id),
    isOwnPlayerCharacter: () => !!o.player,
  };
}

const order = (skills: any[], table: string) => [1, 2, 3, 4, 5, 6, 7, 8].map((place) => getRecommendedSkill(skills, table, place));

describe("recommended skills", () => {
  it("fills the best skill to its cap before the next gets a point", () => {
    const soldier = make({ player: true });
    const ranks = new Array(8).fill(0);
    expect(spendRecommendedSkillPoints(soldier, order(soldier.skills, 'SOL'), ranks, 4, 1)).toBe(0);
    expect(ranks).toEqual([0, 0, 0, 0, 0, 0, 0, 4]);
  });

  it("lets another player's hero learn what companions can't", () => {
    const [hero, companion] = [1000, 2].map((npcId) => Object.assign(make(), { npcId }));
    expect([hero, companion].map((creature) => isSkillBlockedForCreature(creature, 4))).toEqual([false, true]);
  });

  it("goes on in the class's order, two points a rank for cross-class skills", () => {
    const soldier = make({ player: true });
    const ranks = new Array(8).fill(0);
    expect(spendRecommendedSkillPoints(soldier, order(soldier.skills, 'SOL'), ranks, 15, 1)).toBe(1);
    expect(ranks).toEqual([0, 4, 0, 4, 0, 0, 1, 4]);
  });

  it("leaves a place empty when the table has no skill for it", () => {
    const skills = makeSkills();
    skills[2].classData.get('SOL').recommendedLevel = -1;
    expect(getRecommendedSkill(skills, 'SOL', 7)).toBe(-1);
    const ranks = new Array(8).fill(9);
    ranks[2] = 0;
    const soldier = { ...make({ player: true }), skills };
    expect(spendRecommendedSkillPoints(soldier, order(skills, 'SOL'), ranks, 4, 1)).toBe(4);
    expect(ranks[2]).toBe(0);
  });

  it("gives a place the table skips to a skill marked 0", () => {
    const skills = makeSkills();
    skills[2].classData.get('SOL').recommendedLevel = 0;
    expect(getRecommendedSkill(skills, 'SOL', 7)).toBe(2);
    expect(getRecommendedSkill(skills, 'SOL', 1)).toBe(7);
  });
});

describe("skills a companion may take", () => {
  it("keeps Persuade for the player and Stealth and Treat Injury from droids", () => {
    const blocked = (c: any) => [0, 1, 2, 3, 4, 5, 6, 7].filter((id) => isSkillBlockedForCreature(c, id));
    expect(blocked(make({ player: true }))).toEqual([]);
    expect(blocked(make())).toEqual([4]);
    expect(blocked(make({ race: 5 }))).toEqual([2, 4, 7]);
    expect(blocked(make({ race: 5, tag: 'G0T0' }))).toEqual([4, 7]);
  });

  it("treats a skill with its class skill feat as a class skill", () => {
    const c = make({ feats: [188] });
    expect(isClassSkill(c, 2)).toBe(true);
    expect(getSkillPointCost(c, 2)).toBe(1);
    expect(getMaxSkillRank(c, 2, 5)).toBe(8);
    expect(getSkillPointCost(c, 0)).toBe(2);
  });
});

describe("automatic level-up of a second class", () => {
  const classes = [
    { id: 0, skillstable: 'SOL', skillpointbase: 1, level: 7, primaryabil: 'con' },
    { id: 3, skillstable: 'JGD', skillpointbase: 1, level: 0, primaryabil: 'str' },
  ];
  const draftFor = () => ({ ...createEmptyDraft(), classId: 3, newClassLevel: 1, newTotalLevel: 8, skillPointsRemaining: 6 });

  it("goes by the new class alone in K1", () => {
    const c = make({ classes, player: true, ranks: [0, 0, 0, 0, 0, 0, 0, 3] });
    const draft = draftFor();
    useClassLevelForAutoLevelUp(c, draft, classes[1] as any);
    expect(draft.attributeIndex).toBe(-1);
    expect(draft.skillPointsRemaining).toBe(4);
    autoSpendSkillPoints(c, draft, order(c.skills, 'JGD'), GameEngineType.KOTOR);
    // cap 1 + 3: one more Treat Injury, then Persuade
    expect(draft.skillRankChanges).toEqual([0, 0, 0, 0, 3, 0, 0, 1]);
  });

  it("gives a Jedi one Force power in K1, and other classes none", () => {
    const powers = (cls: any) => {
      const draft = { ...draftFor(), powerPicksRemaining: 3 };
      useClassLevelForAutoLevelUp(make({ classes, player: true }), draft, cls);
      return [draft.powerPicksRemaining, draft.hasPowersStep];
    };
    expect(powers(classes[1])).toEqual([1, true]);
    expect(powers(classes[0])).toEqual([0, false]);
  });

  it("goes by the whole character in TSL", () => {
    const c = make({ classes, player: true, ranks: [0, 0, 0, 0, 0, 0, 0, 3] });
    const draft = draftFor();
    autoSpendSkillPoints(c, draft, order(c.skills, 'JGD'), GameEngineType.TSL);
    expect(draft.skillRankChanges).toEqual([0, 0, 0, 0, 0, 0, 0, 6]);
  });
});
