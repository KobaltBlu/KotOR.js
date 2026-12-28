import { describe, expect, test } from "@jest/globals";
import { NWScriptParser } from "@core/nwscript/compiler/NWScriptParser";

describe("comments of engine functions", () => {
  test("every line above a function belongs to it", () => {
    const parser = new NWScriptParser([
      "// 0: Get a number.",
      "// - nMax: one more than the highest",
      "int Random(int nMax);",
      "",
      "// 1: Print it.",
      "void PrintInteger(int nInteger);",
    ].join("\n"));
    expect(parser.engine_actions.map((action) => action.comment)).toEqual([
      "0: Get a number.\n- nMax: one more than the highest",
      "1: Print it.",
    ]);
  });
});
