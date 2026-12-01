import { GameEngineType } from "@core/enums/engine";
import {
  LevelUpAbilityIndex,
  LevelUpStep,
  beginLevelUpDraft,
  clearLevelUpStep,
  grantedForcePowers,
} from "@engine/rules/level-up";
import { getMaxSkillRank } from "@engine/rules/skill-points";
import {
  featPickSlots,
  featPicksFit,
  featRequirementsMet,
  type FeatChooser,
} from "@engine/rules/feat-choice";

function multiclassCreature(): any {
  return {
    skillPoints: 0,
    skills: Array.from({ length: 8 }, () => ({ rank: 0 })),
    classes: [
      { id: 0, level: 2, skillpointbase: 2, hitdie: 10, forcedie: 0, primaryabil: "STR", featGainPoints: [1, 1, 1], featGainBonuses: [], spellGainPoints: [], spellcaster: false },
      { id: 3, level: 1, skillpointbase: 2, hitdie: 10, forcedie: 4, primaryabil: "STR", featGainPoints: [1, 1, 1], featGainBonuses: [], spellGainPoints: [], spellcaster: true },
    ],
    getTotalClassLevel(){ return this.classes.reduce((s: number, c: any) => s + c.level, 0); },
    getINT: () => 10,
    getMainClass(){ return this.classes[1]; },
  };
}

describe("level-up steps", () => {
  it("offers the ability bump on the fourth character level, not class level", () => {
    const draft = beginLevelUpDraft(multiclassCreature(), GameEngineType.KOTOR)!;
    expect(draft.newClassLevel).toBe(2);
    expect(draft.newTotalLevel).toBe(4);
    expect(draft.hasAbilityStep).toBe(true);
    expect(draft.defaultAttributeIndex).toBe(LevelUpAbilityIndex.STR);
  });

  it("clears a step back to how the draft began", () => {
    const draft = beginLevelUpDraft(multiclassCreature(), GameEngineType.KOTOR)!;
    draft.attributeIndex = LevelUpAbilityIndex.CHA;
    draft.skillRankChanges[2] = 2;
    draft.skillPointsRemaining = 0;
    draft.feats = [7];
    draft.featPicksRemaining = 0;
    clearLevelUpStep(draft, LevelUpStep.ABILITIES);
    clearLevelUpStep(draft, LevelUpStep.SKILLS);
    clearLevelUpStep(draft, LevelUpStep.FEATS);
    expect(draft.attributeIndex).toBe(LevelUpAbilityIndex.STR);
    expect(draft.skillRankChanges[2]).toBe(0);
    expect(draft.skillPointsRemaining).toBe(draft.skillPointsBudget);
    expect(draft.feats).toEqual([]);
    expect(draft.featPicksRemaining).toBe(1);
  });

  it("caps skill ranks by the level passed in", () => {
    const creature: any = {
      skills: [{ rank: 0, isClassSkill: () => true }],
      classes: [{ level: 2 }],
      getTotalClassLevel: () => 2,
    };
    expect(getMaxSkillRank(creature, 0, 3)).toBeGreaterThan(getMaxSkillRank(creature, 0));
  });

  it("grants TSL lightsaber forms at Jedi levels 11 to 14 and prestige powers by level", () => {
    expect(grantedForcePowers([{ id: 3, level: 10 }])).toEqual([]);
    expect(grantedForcePowers([{ id: 3, level: 11 }])).toEqual([258]);
    expect(grantedForcePowers([{ id: 4, level: 12 }])).toEqual([265]);
    expect(grantedForcePowers([{ id: 5, level: 14 }])).toEqual([259]);
    expect(grantedForcePowers([{ id: 4, level: 15 }, { id: 15, level: 1 }])).toEqual([144]);
    expect(grantedForcePowers([{ id: 3, level: 15 }, { id: 13, level: 7 }])).toEqual([157]);
    expect(grantedForcePowers([{ id: 3, level: 15 }, { id: 13, level: 8 }])).toEqual([]);
  });
});

describe("feat choice", () => {
  const chooser = (over: Partial<FeatChooser> = {}): FeatChooser => ({
    level: 3, baseAttackBonus: 2, str: 12, dex: 12, int: 12, wis: 12,
    hasFeat: (id) => id === 8,
    canUseSkill: () => true,
    ...over,
  });

  it("checks character level, attack bonus and abilities", () => {
    const improved = { minCharLevel: 4, prereqFeat1: 8, prereqFeat2: -1 };
    expect(featRequirementsMet(improved, chooser())).toBe(false);
    expect(featRequirementsMet(improved, chooser({ level: 4 }))).toBe(true);
    expect(featRequirementsMet({ minAttackBonus: 3 }, chooser())).toBe(false);
    expect(featRequirementsMet({ minStr: 13 }, chooser())).toBe(false);
    expect(featRequirementsMet({ minCharLevel: -1, minStr: -1 }, chooser())).toBe(true);
  });

  it("needs both prerequisites and one of the or-feats", () => {
    expect(featRequirementsMet({ prereqFeat1: 9 }, chooser())).toBe(false);
    expect(featRequirementsMet({ orReqFeat0: 9, orReqFeat1: 8 }, chooser())).toBe(true);
    expect(featRequirementsMet({ orReqFeat0: 9, orReqFeat1: 10 }, chooser())).toBe(false);
  });

  it("needs the required skill", () => {
    expect(featRequirementsMet({ reqSkill: 3 }, chooser({ canUseSkill: () => false }))).toBe(false);
    expect(featRequirementsMet({ reqSkill: -1 }, chooser({ canUseSkill: () => false }))).toBe(true);
  });

  it("fits feats to normal and bonus picks by their class list entry", () => {
    const normal = featPickSlots(0);
    const either = featPickSlots(1);
    const bonus = featPickSlots(2);
    expect(featPickSlots(3)).toEqual({ normal: false, bonus: false });
    expect(featPicksFit([normal], 1, 0)).toBe(true);
    expect(featPicksFit([bonus], 1, 0)).toBe(false);
    expect(featPicksFit([bonus, either], 1, 1)).toBe(true);
    expect(featPicksFit([normal, normal], 1, 1)).toBe(false);
    expect(featPicksFit([featPickSlots(3)], 1, 1)).toBe(false);
  });
});
