import { describe, expect, test } from "@jest/globals";
import { CExoLocString } from "@core/resource/CExoLocString";
import { CExoLocSubString } from "@core/resource/CExoLocSubString";
import {
  mainStringIndex,
  withMainText,
  withString,
  withStringAdded,
  withStringRemoved,
  withTalkString,
} from "@apps/forge/helpers/locStringEdits";

const text = (resref: number, ...strings: [number, string][]) => {
  const loc = new CExoLocString(resref);
  strings.forEach(([id, str]) => loc.addSubString(new CExoLocSubString(id, str)));
  return loc;
};
const says = (loc: CExoLocString) => [loc.RESREF, ...loc.getStrings().map((sub) => [sub.GetStringID(), sub.str])];

describe("editing a localized text", () => {
  test("typing into one that has none gives it the user's language", () => {
    expect(says(withMainText(text(-1), 2, "Bonjour"))).toEqual([-1, [2, "Bonjour"]]);
  });

  test("typing over a talk table string replaces it", () => {
    expect(says(withMainText(text(1200), 0, "Hello"))).toEqual([-1, [0, "Hello"]]);
  });

  test("the text box shows the user's language, or else the first", () => {
    const loc = text(-1, [0, "Hello"], [2, "Bonjour"]);
    expect(mainStringIndex(loc, 2)).toBe(1);
    expect(mainStringIndex(loc, 4)).toBe(0);
    expect(says(withMainText(loc, 2, "Salut"))).toEqual([-1, [0, "Hello"], [2, "Salut"]]);
  });

  test("emptying the only text leaves none, and one of several stays empty", () => {
    expect(says(withMainText(text(-1, [0, "H"]), 0, ""))).toEqual([-1]);
    expect(says(withMainText(text(-1, [0, "H"], [2, "S"]), 0, ""))).toEqual([-1, [0, ""], [2, "S"]]);
  });

  test("languages are added, changed and removed, and a talk table string takes their place", () => {
    const loc = withStringAdded(text(-1, [0, "Hello"]), 4);
    expect(says(loc)).toEqual([-1, [0, "Hello"], [4, ""]]);
    expect(says(withString(loc, 1, { language: 1, gender: 1, str: "Allo" }))).toEqual([-1, [0, "Hello"], [3, "Allo"]]);
    expect(says(withStringRemoved(loc, 0))).toEqual([-1, [4, ""]]);
    expect(says(withTalkString(loc, 99))).toEqual([99]);
    expect(says(withTalkString(text(99), -1))).toEqual([-1]);
  });

  test("the text it was given stays as it was", () => {
    const loc = text(-1, [0, "Hello"]);
    withMainText(loc, 0, "Bye");
    withString(loc, 0, { language: 3 });
    expect(says(loc)).toEqual([-1, [0, "Hello"]]);
  });
});
