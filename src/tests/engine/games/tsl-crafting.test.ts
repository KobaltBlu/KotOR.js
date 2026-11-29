/**
 * @jest-environment node
 *
 * TSL lab station (chemicalcreate.2da) and workbench (itemcreate.2da) rules.
 */
import { describe, expect, it } from "@jest/globals";
import {
  CHEMICAL_CREATE_GROUPS,
  COMPONENT_CREATE_GROUPS,
  componentPieceValue,
  itemCreateAlignBucket,
  itemCreateRecipeVisible,
  readItemCreateRows,
  craftBreakdownConfirmLimit,
  craftBreakdownValue,
  craftCreateConfirmLimit,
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
    expect(craftBreakdownValue(150, treatInjuryDiscountFactor(12))).toBe(90);
    expect(craftBreakdownValue(1, treatInjuryDiscountFactor(1))).toBe(1);
  });

  it('asks before creating above 50 per level, and before breaking down above min(50 per level, 250)', () => {
    expect(craftCreateConfirmLimit(9)).toBe(450);
    expect(craftCreateConfirmLimit(undefined)).toBe(50);
    expect(craftBreakdownConfirmLimit(3)).toBe(150);
    expect(craftBreakdownConfirmLimit(9)).toBe(250);
    expect(craftBreakdownConfirmLimit(undefined)).toBe(250);
  });

  it('numbers the create groups in filter order, mines before grenades', () => {
    expect(CHEMICAL_CREATE_GROUPS).toEqual({ HEALTH: 0, STIMS: 1, MINES: 2, GRENADES: 3 });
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

describe('TSL workbench', () => {
  it('builds and breaks down at max(1, cost / 20)', () => {
    expect(componentPieceValue(1700)).toBe(85);
    expect(componentPieceValue(19)).toBe(1);
  });

  it('numbers the create groups in filter order, Armor first', () => {
    expect(COMPONENT_CREATE_GROUPS).toEqual({ ARMOR: 0, RANGED: 1, MELEE: 2, LIGHTSABER: 3, MISC: 4 });
  });

  it('reads itemcreate rows in order and stops at the first incomplete row', () => {
    const rows = [
      { label: 'u_r_targ_01', skill: '4', group: '1', level: '0', align: '0', base_skill: '3' },
      { label: 'w_melee_06', skill: '10', group: '4', level: '0', align: '0', base_skill: '5' },
      { label: 'broken', skill: '10', group: '4', level: '****', align: '0', base_skill: '5' },
      { label: 'w_melee_15', skill: '19', group: '4', level: '0', align: '0', base_skill: '5' },
    ];
    expect(readItemCreateRows(rows).map((r) => [r.label, r.group, r.skill, r.baseSkill])).toEqual([
      ['u_r_targ_01', 1, 4, 3],
      ['w_melee_06', 4, 10, 5],
    ]);
  });

  it('lists recipes by group, skill + 8, level and alignment', () => {
    const recipe = { rowIndex: 0, label: 'x', group: 3, skillLevel: 12, skill: 12, baseSkill: 5, level: 10, align: 2 };
    const rank = () => 4;
    expect(itemCreateRecipeVisible(recipe, 3, rank, 10, 2)).toBe(true);
    expect(itemCreateRecipeVisible(recipe, 3, rank, 9, 2)).toBe(false);
    expect(itemCreateRecipeVisible(recipe, 3, rank, 10, 1)).toBe(false);
    expect(itemCreateRecipeVisible(recipe, 3, () => 3, 10, 2)).toBe(false);
    expect(itemCreateAlignBucket(20)).toBe(3);
    expect(itemCreateAlignBucket(50)).toBe(1);
    expect(itemCreateAlignBucket(80)).toBe(2);
  });
});
