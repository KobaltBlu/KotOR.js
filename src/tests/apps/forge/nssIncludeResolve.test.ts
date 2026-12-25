import { describe, expect, test } from "@jest/globals";
import {
  collectNssIncludeResrefs,
  normalizeNssIncludeResref,
} from "@apps/forge/helpers/nssIncludeResref";
import {
  describeNssProblem,
  hasNssEntryPoint,
  includeLineOf,
  locateNssProblems,
  mergeNssSource,
} from "@apps/forge/helpers/nssSource";

describe("normalizeNssIncludeResref", () => {
  test("strips quotes, extension, and case", () => {
    expect(normalizeNssIncludeResref("k_inc_generic")).toBe("k_inc_generic");
    expect(normalizeNssIncludeResref("K_Inc_Generic.NSS")).toBe("k_inc_generic");
    expect(normalizeNssIncludeResref('"k_inc_generic.nss"')).toBe("k_inc_generic");
  });
});

describe("collectNssIncludeResrefs", () => {
  test("collects unique resrefs from quoted and unquoted includes", () => {
    const source = [
      '#include "k_inc_generic.nss"',
      "#include k_inc_debug",
      '#include "k_inc_generic"',
      "void main() {}",
    ].join("\n");
    expect(collectNssIncludeResrefs(source)).toEqual(["k_inc_generic", "k_inc_debug"]);
  });
});

describe("a script joined with its includes", () => {
  const includes = new Map([["k_inc_a", "int A = 1;\r\nint B = 2;\r\n"], ["k_inc_b", "int C;"]]);
  const script = '#include "k_inc_b"\nvoid main(){\n  bad;\n}';
  // As the parser gives it: counting from 0.
  const at = (line: number) => ({ message: `oops @ ${line - 1}:2`, offender: { source: { first_line: line - 1, first_column: 2, last_line: line - 1, last_column: 5 } } });
  const lineOf = (merged: string, text: string) => merged.split("\n").findIndex((line) => line.includes(text)) + 1;

  test("a problem is placed in the file it is in", () => {
    const merged = mergeNssSource(includes, script);
    const [inScript, inInclude, first] = locateNssProblems(merged, [
      at(lineOf(merged.code, "bad;")), at(lineOf(merged.code, "int C;")), at(lineOf(merged.code, "int B")),
    ]);
    expect(inScript).toEqual({ message: "oops", line: 3, column: 3, endLine: 3, endColumn: 6 });
    expect(inInclude).toMatchObject({ include: "k_inc_b", line: 1 });
    expect(describeNssProblem(first)).toBe("k_inc_a.nss line 2: oops");
  });

  test("a script without includes starts at line 1", () => {
    expect(locateNssProblems(mergeNssSource(new Map(), script), [at(3)])[0]).toMatchObject({ line: 3 });
  });

  test("a problem without a position is about the whole script", () => {
    expect(locateNssProblems(mergeNssSource(includes, script), [{ message: "no" }])).toEqual([{ message: "no" }]);
  });

  test("an include is found on its line, a nested one on the first include's", () => {
    const source = '// notes\n#include "one"\n#include "two"\n';
    expect([includeLineOf(source, "two"), includeLineOf(source, "deep")]).toEqual([3, 2]);
  });

  test("only code counts as a way in", () => {
    expect(hasNssEntryPoint("void main()\n{}")).toBe(true);
    expect(hasNssEntryPoint("int StartingConditional() { return 1; }")).toBe(true);
    expect(hasNssEntryPoint('// void main()\n/* void main() */ string S = "void main()"; int mainly(){ return 1; }')).toBe(false);
  });
});
