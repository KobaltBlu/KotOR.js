/**
 * @jest-environment node
 *
 * SWMG_GetSwoopUpgrade reports the fitted upgrade's level from
 * swoopupgrade.2da, and 0 for an empty slot. The race scripts scale top speed
 * by (1 + 0.2 * level): a -1 here slowed Onderon's gear 1 below the speed it
 * needs to shift.
 */
import { describe, expect, it } from "@jest/globals";
import { swoopUpgradeLevel, type SwoopUpgradeTable } from "@engine/module/minigame/swoopUpgradeLevel";

const levels = ["0", "1", "2", "3", "4", "1", "2", "3", "4", "1", "2", "3", "4"];
const table: SwoopUpgradeTable = {
  getRowByIndex: (index: number) => (index >= 0 && index < levels.length ? { level: levels[index] } : undefined),
};

describe("swoop upgrade level", () => {
  it("is 0 for an empty slot", () => {
    expect(swoopUpgradeLevel(0, [-1, -1, -1], table)).toBe(0);
    expect(swoopUpgradeLevel(1, [0, 0, 0], table)).toBe(0);
  });

  it("is the upgrade's level, not its row", () => {
    // SwoopEngine03 (row 3), SwoopAccel02 (row 6), SwoopFrame01 (row 9).
    const rows = [3, 6, 9];
    expect(swoopUpgradeLevel(0, rows, table)).toBe(3);
    expect(swoopUpgradeLevel(1, rows, table)).toBe(2);
    expect(swoopUpgradeLevel(2, rows, table)).toBe(1);
  });

  it("is 0 for a row past the table, a missing table or an unknown slot", () => {
    expect(swoopUpgradeLevel(0, [99, 0, 0], table)).toBe(0);
    expect(swoopUpgradeLevel(0, [3, 0, 0], undefined)).toBe(0);
    expect(swoopUpgradeLevel(5, [3, 6, 9], table)).toBe(0);
  });
});
