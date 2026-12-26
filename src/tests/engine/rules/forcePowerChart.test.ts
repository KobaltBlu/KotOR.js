/**
 * @jest-environment node
 *
 * Force power level-up chart rules, on rows from K1 spells.2da.
 */
import { describe, expect, it } from "@jest/globals";
import {
  buildForcePowerChart,
  canChooseForcePower,
  forcePowerRequiredLevel,
  recommendedForcePowers,
  type ForcePowerChooser,
  type ForcePowerRow,
} from "@engine/rules/forcePowerChart";
import "@engine/module";
import { TalentSpell } from "@engine/talents/TalentSpell";

/** id, label, level (guardian = consular = sentinel), prerequisites, light_recom, dark_recom. */
function power(id: number, label: string, level: number, prerequisites: number[], light: number, dark: number): ForcePowerRow {
  return { id, label, userType: 1, prerequisites, guardian: level, consular: level, sentinel: level, light_recom: light, dark_recom: dark } as ForcePowerRow;
}

const spells: (ForcePowerRow | null)[] = [];
for (const row of [
  power(23, "FORCE_POWER_FORCE_PUSH", 0, [], 4, 15),
  power(26, "FORCE_POWER_FORCE_WAVE", 15, [23, 27], 6, 17),
  power(27, "FORCE_POWER_FORCE_WHIRLWIND", 9, [23], 5, 16),
  power(43, "FORCE_POWER_SHOCK", 0, [], 0, 1),
  power(35, "FORCE_POWER_LIGHTNING", 9, [43], 0, 2),
  power(25, "FORCE_POWER_FORCE_STORM", 18, [43, 35], 0, 3),
  power(46, "FORCE_POWER_STUN", 0, [], 1, 0),
  power(10, "FORCE_POWER_CURE", 6, [], 6, 0),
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

  it("rows start at a power without prerequisites and follow its tiers", () => {
    const rows = buildForcePowerChart(spells).map((row) => row.map((p) => p.label));
    expect(rows).toEqual([
      ["FORCE_POWER_CURE"],
      ["FORCE_POWER_FORCE_PUSH", "FORCE_POWER_FORCE_WHIRLWIND", "FORCE_POWER_FORCE_WAVE"],
      ["FORCE_POWER_SHOCK", "FORCE_POWER_LIGHTNING", "FORCE_POWER_FORCE_STORM"],
      ["FORCE_POWER_STUN"],
    ]);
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
