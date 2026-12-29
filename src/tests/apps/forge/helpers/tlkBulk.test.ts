import { describe, expect, test } from "@jest/globals";
import { decodeCsv, findTlkReplacements, parseCsv, readTlkCsv, tlkToCsv } from "@apps/forge/helpers/tlkBulk";
import { TLKString } from "@core/resource/TLKString";

const line = (text: string, sound = "", seconds = 0, flags = 7) =>
  new TLKString(flags, sound, 0, 0, 0, text.length, TLKString.soundLengthFromSeconds(seconds), text);

describe("replacing text in a talk table", () => {
  const strings = [line("The Jedi and the jedi"), line("Jedis"), line("none"), line("costs $1 (a+b)")];
  const found = (options: Parameters<typeof findTlkReplacements>[1]) =>
    findTlkReplacements(strings, options).map(({ index, after, count }) => [index, after, count]);

  test("in any case, or only as written", () => {
    expect(found({ find: "jedi", replace: "Sith" })).toEqual([[0, "The Sith and the Sith", 2], [1, "Siths", 1]]);
    expect(found({ find: "jedi", replace: "Sith", matchCase: true })).toEqual([[0, "The Jedi and the Sith", 1]]);
  });
  test("whole words, also next to accented letters", () => {
    expect(found({ find: "jedi", replace: "Sith", wholeWords: true }).map(([index]) => index)).toEqual([0]);
    expect(findTlkReplacements([line("caf\u00e9")], { find: "caf", replace: "x", wholeWords: true })).toEqual([]);
  });
  test("symbols are taken as they are, on both sides", () => {
    expect(found({ find: "(a+b)", replace: "$& $1" })).toEqual([[3, "costs $1 $& $1", 1]]);
  });
  test("nothing to look for, or nothing that would change", () => {
    expect(found({ find: "", replace: "x" })).toEqual([]);
    expect(found({ find: "none", replace: "none" })).toEqual([]);
  });
});

describe("a talk table as CSV", () => {
  const strings = [
    line("Plain"), line('Say "hi", then\r\ngo; now', "n_bastila01", 2.3), line(" padded "), line("", "", 0, 0), line("caf\u00e9"),
  ];

  test("comes back the same, also with a spreadsheet's line breaks", () => {
    const csv = tlkToCsv(strings);
    expect(csv.split("\r\n")[0]).toBe("\uFEFFID,Text,Sound,Sound Length,Volume Variance,Pitch Variance");
    expect(csv).toContain(",n_bastila01,2.3,");
    expect(readTlkCsv(csv, strings)).toEqual({ changed: [], added: [] });
    expect(readTlkCsv(csv.replace(/\r\n/g, "\n"), strings)).toEqual({ changed: [], added: [] });
  });

  test("only what differs changes, and line breaks stay the string's own kind", () => {
    expect(readTlkCsv('Text,ID\n"Say\nbye",1\nPlain,0\n', strings)).toEqual({ changed: [{ index: 1, update: { Value: "Say\r\nbye" } }], added: [] });
  });

  test("semicolons, decimal commas and Windows' own encoding", () => {
    const bytes = Uint8Array.from("ID;Text;Sound Length\r\n1;th\u00e9;1,5\r\n", (ch) => ch.charCodeAt(0));
    expect(readTlkCsv(decodeCsv(bytes), strings).changed).toEqual([
      { index: 1, update: { Value: "th\u00e9", SoundLength: TLKString.soundLengthFromSeconds(1.5) } },
    ]);
  });

  test("new strings follow the last one", () => {
    expect(readTlkCsv("ID,Text\n6,b\n5,a\n", strings).added).toEqual([{ Value: "a" }, { Value: "b" }]);
    expect(() => readTlkCsv("ID,Text\n7,b\n", strings)).toThrow("there is no string 5");
  });

  test.each([
    ["Text\nx\n", 'no "ID" column'],
    ["ID,Words\n0,x\n", "none of the columns"],
    ["ID,Text\n0,a\n0,b\n", "Line 3: string 0 is in the file twice"],
    ["ID,Text\nx,a\n", 'Line 2: "x" is not a string ID'],
    ["ID,Text\n,a\n", "Line 2: it has no string ID"],
    ["ID,Sound\n0,a_name_that_is_too_long\n", "longer than 16"],
    ["ID,Sound Length\n0,long\n", "not a sound length"],
    ["ID,Pitch Variance\n0,-1\n", "not a whole number"],
    ['ID,Text\n0,"open\n', "never closed"],
  ])("what is wrong is told: %j", (csv, reason) => {
    expect(() => readTlkCsv(csv, strings)).toThrow(reason);
  });

  test("a row's line is counted past line breaks in cells", () => {
    expect(parseCsv('a,b\n"x\ny",1\nz,2\n').map((row) => row.line)).toEqual([1, 2, 4]);
  });
});
