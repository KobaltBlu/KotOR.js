/**
 * @jest-environment node
 *
 * TSL lab station rules on chemicalcreate.2da rows.
 */
import { describe, expect, it } from "@jest/globals";
import {
  chemicalBreakdownConfirmLimit,
  chemicalBreakdownValue,
  chemicalCreateConfirmLimit,
  chemicalCreateCost,
  chemicalRecipeVisible,
  readChemicalCreateRows,
  treatInjuryDiscountFactor,
} from "@engine/games/tsl-crafting";

describe('TSL lab station', () => {
  it('sells at half the item cost, at least 1', () => {
    expect(chemicalCreateCost(300)).toBe(150);
    expect(chemicalCreateCost(3)).toBe(1);
    expect(chemicalCreateCost(0)).toBe(1);
  });

  it('scales the breakdown value by Treat Injury rank / 20, at most 1', () => {
    expect(treatInjuryDiscountFactor(12)).toBeCloseTo(0.6);
    expect(treatInjuryDiscountFactor(25)).toBe(1);
    expect(chemicalBreakdownValue(150, treatInjuryDiscountFactor(12))).toBe(90);
    expect(chemicalBreakdownValue(1, treatInjuryDiscountFactor(1))).toBe(1);
  });

  it('asks before creating above 50 per level, and before breaking down above min(50 per level, 250)', () => {
    expect(chemicalCreateConfirmLimit(9)).toBe(450);
    expect(chemicalCreateConfirmLimit(undefined)).toBe(50);
    expect(chemicalBreakdownConfirmLimit(3)).toBe(150);
    expect(chemicalBreakdownConfirmLimit(9)).toBe(250);
    expect(chemicalBreakdownConfirmLimit(undefined)).toBe(250);
  });

  it('reads recipe rows in order and stops at the first incomplete row', () => {
    const rows = [
      { label: 'g_i_medeqpmnt01', group: '0', skilllevel: '0', base_skill: '7' },
      { label: 'g_i_adrnaline001', group: '1', skilllevel: '4', base_skill: '7' },
      { label: 'g_i_trapkit001', group: '2', skilllevel: '****', base_skill: '1' },
      { label: 'g_i_trapkit002', group: '2', skilllevel: '2', base_skill: '1' },
    ];
    const recipes = readChemicalCreateRows(rows);
    expect(recipes.map((r) => [r.label, r.group, r.skillLevel, r.baseSkill])).toEqual([
      ['g_i_medeqpmnt01', 0, 0, 7],
      ['g_i_adrnaline001', 1, 4, 7],
    ]);
  });

  it('lists recipes up to 8 skill levels above the rank', () => {
    const recipe = { rowIndex: 0, label: 'x', group: 1, skillLevel: 12, baseSkill: 7 };
    expect(chemicalRecipeVisible(recipe, 1, () => 4)).toBe(true);
    expect(chemicalRecipeVisible(recipe, 1, () => 3)).toBe(false);
    expect(chemicalRecipeVisible(recipe, 0, () => 20)).toBe(false);
  });
});
