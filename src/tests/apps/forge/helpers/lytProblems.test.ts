import { describe, expect, test } from "@jest/globals";
import { LYTObject } from "@core/resource/LYTObject";
import { hasLytErrors, lytProblems } from "@apps/forge/helpers/lytProblems";

const layout = (rooms: string[], count: number | string = rooms.length) => [
  "#MAXLAYOUT ASCII", "filedependancy a.max", "beginlayout",
  `   roomcount ${count}`, ...rooms.map((room) => `      ${room}`),
  "   trackcount 0", "   obstaclecount 0",
  "   doorhookcount 1", "      a door 0 1 2 3 0 0 0 1.0e0",
  "donelayout",
].join("\r\n");

describe("what is wrong in a layout", () => {
  test("nothing, in a good one", () => {
    expect(lytProblems(layout(["a 1 -2.5 .5", "b 0 0 +3."]))).toEqual([]);
  });

  test("a count that isn't how many there are", () => {
    expect(lytProblems(layout(["a 1 2 3"], 5))).toEqual([
      { line: 4, severity: "warning", message: "Room count mismatch: declared 5, found 1." },
    ]);
    expect(hasLytErrors(layout(["a 1 2 3"], 5))).toBe(false);
  });

  test("a value that isn't a number", () => {
    const problems = lytProblems(layout(["a 1 2 3", "b 1,5 x 0"]));
    expect(problems).toEqual([{ line: 6, severity: "error", message: '"1,5", "x" aren\'t numbers. Use a point for decimals.' }]);
  });

  test("one is read as 0, never written as NaN", () => {
    const read = new LYTObject(new TextEncoder().encode(layout(["a 1 x 3"])));
    expect(read.rooms[0].position).toEqual({ x: 1, y: 0, z: 3 });
    expect(new TextDecoder().decode(read.export())).not.toContain("NaN");
  });
});
