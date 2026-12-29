/**
 * @jest-environment node
 *
 * Force power level-up chart rules, on rows from K1 spells.2da.
 */
import { describe, expect, it } from "@jest/globals";
import {
  buildForcePowerChart,
  canChooseForcePower,
  forcePowerRecommendation,
  forcePowerRequiredLevel,
  recommendedForcePowers,
  type ForcePowerChooser,
  type ForcePowerRow,
} from "@engine/rules/forcePowerChart";
import "@engine/module";
import { TalentSpell } from "@engine/talents/TalentSpell";

type Place = Pick<ForcePowerRow, "forcefriendly" | "forcehostile" | "forcepassive" | "forcepriority">;

/** id, label, level (guardian = consular = sentinel), prerequisites, light_recom, dark_recom, place on the force menu. */
function power(id: number, label: string, level: number, prerequisites: number[], light: number, dark: number, place: Place = {}): ForcePowerRow {
  return { id, label, userType: 1, prerequisites, guardian: level, consular: level, sentinel: level, light_recom: light, dark_recom: dark, ...place } as ForcePowerRow;
}
const hostile = (slot: number, tier: number): Place => ({ forcehostile: slot, forcepriority: tier });

const spells: (ForcePowerRow | null)[] = [];
for (const row of [
  power(23, "FORCE_POWER_FORCE_PUSH", 0, [], 2, 15, hostile(6, 0)),
  power(26, "FORCE_POWER_FORCE_WAVE", 15, [23, 27], 5, 17, hostile(6, 2)),
  power(27, "FORCE_POWER_FORCE_WHIRLWIND", 9, [23], 3, 16, hostile(6, 1)),
  power(43, "FORCE_POWER_SHOCK", 0, [], 0, 1, hostile(5, 0)),
  power(35, "FORCE_POWER_LIGHTNING", 9, [43], 0, 2, hostile(5, 1)),
  power(25, "FORCE_POWER_FORCE_STORM", 18, [43, 35], 0, 3, hostile(5, 2)),
  power(46, "FORCE_POWER_STUN", 0, [], 1, 0, hostile(0, 0)),
  power(10, "FORCE_POWER_CURE", 6, [], 4, 0, { forcefriendly: 0, forcepriority: 0 }),
]) spells[row.id] = row;
spells[60] = { id: 60, label: "SPECIAL_ABILITY_BATTLE_MEDITATION", userType: 2, prerequisites: [] } as ForcePowerRow;

function chooser(over: Partial<ForcePowerChooser> & { owned?: number[]; picked?: number[] } = {}): ForcePowerChooser {
  const owned = new Set(over.owned ?? []), picked = new Set(over.picked ?? []);
  return {
    classId: 3, totalLevel: 8, isPlayer: true, picksRemaining: 1,
    owns: (id) => owned.has(id), chosen: (id) => picked.has(id),
    ...over,
  };
}

describe("force power chart", () => {
  it("reads the Weapon Master's levels from TSL's column", () => {
    const weaponMaster = 11;
    const crush = TalentSpell.From2DA({ label: "FORCE_POWER_CRUSH_OPPOSITION_I", usertype: "1", weapmstr: "-1" });
    const wave = TalentSpell.From2DA({ label: "FORCE_POWER_FORCE_WAVE", usertype: "1", weapmstr: "15" });
    expect(forcePowerRequiredLevel(crush, weaponMaster)).toBeUndefined();
    expect(forcePowerRequiredLevel(wave, weaponMaster)).toBe(15);
  });

  it("rows hold the tiers of a menu slot: friendly, then passive, then hostile, by slot", () => {
    const affect = power(6, "FORCE_POWER_AFFECT_MIND", 0, [], 28, 29, { forcepassive: 0, forcepriority: 0 });
    const rows = buildForcePowerChart([...spells, affect]).map((row) => row.map((p) => p.label));
    expect(rows).toEqual([
      ["FORCE_POWER_CURE"],
      ["FORCE_POWER_AFFECT_MIND"],
      ["FORCE_POWER_STUN"],
      ["FORCE_POWER_SHOCK", "FORCE_POWER_LIGHTNING", "FORCE_POWER_FORCE_STORM"],
      ["FORCE_POWER_FORCE_PUSH", "FORCE_POWER_FORCE_WHIRLWIND", "FORCE_POWER_FORCE_WAVE"],
    ]);
  });

  it("leaves out rows the class can't learn when a class is given", () => {
    const fury = power(164, "FORCE_POWER_FURY", -1, [], 0, 0, { forcefriendly: 15, forcepriority: 0 });
    expect(buildForcePowerChart([fury])).toHaveLength(1);
    expect(buildForcePowerChart([fury], 3)).toEqual([]);
  });

  it("reads up to five prerequisites and master powers, split by _ or :", () => {
    const wave = TalentSpell.From2DA({ label: "WAVE", usertype: "1", prerequisites: "_23:27", masterspell: "1_2_3_4_5_6", guardian: "0" });
    expect(wave.prerequisites).toEqual([23, 27]);
    expect(wave.masterspells).toEqual([1, 2, 3, 4, 5]);
    expect(canChooseForcePower(wave, chooser({ owned: [23, 27] }))).toBe(false);
    expect(canChooseForcePower(wave, chooser({ owned: [23, 27, 1, 2, 3, 4], picked: [5] }))).toBe(true);
  });

  it("turns to the dark recommendations at alignment 40 and below", () => {
    expect(forcePowerRecommendation(spells[23]!, 41)).toBe(2);
    expect(forcePowerRecommendation(spells[23]!, 40)).toBe(15);
  });

  it("can ask more of a known prerequisite than of one just chosen", () => {
    const tired = { totalLevel: 9, countsAsKnown: () => false };
    expect(canChooseForcePower(spells[27]!, chooser({ ...tired, owned: [23] }))).toBe(false);
    expect(canChooseForcePower(spells[27]!, chooser({ ...tired, picked: [23] }))).toBe(true);
  });

  it("reads the Jedi class's level column and refuses other classes", () => {
    expect(forcePowerRequiredLevel(spells[27]!, 3)).toBe(9);
    expect(forcePowerRequiredLevel(spells[27]!, 4)).toBe(9);
    expect(forcePowerRequiredLevel(spells[27]!, 0)).toBeUndefined();
  });

  it("needs the character level, the prerequisites (known or chosen) and a pick", () => {
    expect(canChooseForcePower(spells[23]!, chooser())).toBe(true);
    expect(canChooseForcePower(spells[27]!, chooser({ owned: [23] }))).toBe(false); // level 9
    expect(canChooseForcePower(spells[27]!, chooser({ owned: [23], totalLevel: 9 }))).toBe(true);
    expect(canChooseForcePower(spells[27]!, chooser({ picked: [23], totalLevel: 9 }))).toBe(true);
    expect(canChooseForcePower(spells[27]!, chooser({ totalLevel: 9 }))).toBe(false); // no Push
    expect(canChooseForcePower(spells[23]!, chooser({ owned: [23] }))).toBe(false);
    expect(canChooseForcePower(spells[23]!, chooser({ picksRemaining: 0 }))).toBe(false);
    expect(canChooseForcePower(spells[23]!, chooser({ classId: 0 }))).toBe(false);
  });

  it("recommends by alignment, letting a pick unlock its next tier", () => {
    const light = recommendedForcePowers(spells, chooser({ picksRemaining: 2 }), 80).map((p) => p.label);
    expect(light).toEqual(["FORCE_POWER_STUN", "FORCE_POWER_FORCE_PUSH"]);
    const dark = recommendedForcePowers(spells, chooser({ picksRemaining: 2, totalLevel: 9 }), 10).map((p) => p.label);
    expect(dark).toEqual(["FORCE_POWER_SHOCK", "FORCE_POWER_LIGHTNING"]);
  });

  it("keeps Affect Mind and Dominate Mind for the player's own character", () => {
    const affect = power(6, "FORCE_POWER_AFFECT_MIND", 0, [], 28, 29);
    const dominate = power(14, "FORCE_POWER_DOMINATE", 6, [6], 29, 30);
    expect(canChooseForcePower(affect, chooser())).toBe(true);
    expect(canChooseForcePower(dominate, chooser({ owned: [6] }))).toBe(true);
    expect(canChooseForcePower(affect, chooser({ isPlayer: false }))).toBe(false);
    expect(canChooseForcePower(dominate, chooser({ isPlayer: false, owned: [6] }))).toBe(false);
    expect(canChooseForcePower(spells[23]!, chooser({ isPlayer: false }))).toBe(true);
  });
});
