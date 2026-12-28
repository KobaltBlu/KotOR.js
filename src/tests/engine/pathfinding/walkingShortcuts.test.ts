/**
 * Values walking creatures ask for every frame, read without the long way round.
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));

import { getCreatureSpeedRates } from "@engine/pathfinding/movementRate";
import { Action } from "@engine/actions/Action";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";

describe("walking shortcuts", () => {
  it("reads a speed row again after its values change", () => {
    const row: any = { walkrate: "1.75", runrate: "5.40" };
    const table: any = { rows: { 0: row, 1: { walkrate: "****", runrate: 3 } } };
    expect(getCreatureSpeedRates(0, undefined, table)).toEqual({ walk: 1.75, run: 5.4, rowIndex: 0 });
    row.walkrate = 2;
    expect(getCreatureSpeedRates(0, undefined, table).walk).toBe(2);
    expect(getCreatureSpeedRates(1, undefined, table, 1.7)).toEqual({ walk: 1.7, run: 3, rowIndex: 1 });
  });

  it("keeps float parameters as reading them as text would", () => {
    const action = new Action();
    for (const value of [0, -0, 1.1, -29.983333333333334, 1e-9, 1e300, 0.1 + 0.2, NaN, Infinity, "2.5", "3.5m", "x", undefined, null]) {
      action.setParameter(0, ActionParameterType.FLOAT, value);
      const text = parseFloat(value as string);
      expect(Object.is(action.getParameter(0), isNaN(text) ? 0 : text)).toBe(true);
    }
  });
});
