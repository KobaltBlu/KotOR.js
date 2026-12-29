import { describe, expect, test } from "@jest/globals";
import { gffSource, mergeGffStruct, sameGffStruct } from "@apps/forge/helpers/gffMerge";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { CExoLocString } from "@core/resource/CExoLocString";
import { CExoLocSubString } from "@core/resource/CExoLocSubString";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";

const { BYTE, INT, FLOAT, CEXOLOCSTRING, RESREF, LIST } = GFFDataType;
const make = (...fields: [number, string, any][]) => {
  const struct = new GFFStruct(1);
  fields.forEach(([type, label, value]) => {
    if (type === LIST) struct.addList(label, value);
    else struct.addField(new GFFField(type, label, value));
  });
  return struct;
};
const shape = (struct: GFFStruct) => struct.fields.map((field) => [GFFDataType[field.type], field.label, field.getValue()]);

describe("putting an edit into the file as it was", () => {
  test("a changed number keeps the type the file has for it, unless it no longer fits", () => {
    const original = make([BYTE, "Volume", 90]);
    const source = gffSource(original, make([FLOAT, "Volume", 90]));
    expect(shape(mergeGffStruct(source, make([FLOAT, "Volume", 80])))).toEqual([["BYTE", "Volume", 80]]);
    expect(shape(mergeGffStruct(source, make([INT, "Volume", 300])))).toEqual([["INT", "Volume", 300]]);
  });

  test("a field the editor adds on its own isn't written until it is set", () => {
    const source = gffSource(make([INT, "A", 1]), make([INT, "A", 1], [INT, "B", 0]));
    expect(shape(mergeGffStruct(source, make([INT, "A", 1], [INT, "B", 0])))).toEqual([["INT", "A", 1]]);
    expect(shape(mergeGffStruct(source, make([INT, "A", 1], [INT, "B", 5])))).toEqual([["INT", "A", 1], ["INT", "B", 5]]);
  });

  test("a field the editor took out goes", () => {
    const source = gffSource(make([INT, "A", 1], [INT, "B", 2]), make([INT, "A", 1], [INT, "B", 2]));
    expect(shape(mergeGffStruct(source, make([INT, "A", 1])))).toEqual([["INT", "A", 1]]);
  });

  test("editing one language of a text keeps the others", () => {
    const text = (...parts: [number, string][]) => {
      const made = new CExoLocString(-1);
      parts.forEach(([id, value]) => made.addSubString(new CExoLocSubString(id, value)));
      return made;
    };
    const source = gffSource(make([CEXOLOCSTRING, "Name", text([0, "Door"], [2, "Porte"])]), make([CEXOLOCSTRING, "Name", text([0, "Door"])]));
    const merged = mergeGffStruct(source, make([CEXOLOCSTRING, "Name", text([0, "Gate"])]));
    expect(merged.fields[0].cexoLocString.getStrings().map((part) => part.str)).toEqual(["Gate", "Porte"]);
  });

  test("list entries keep their own fields when others are added, moved or removed", () => {
    const item = (name: string, own?: number) => make([RESREF, "Res", name], ...(own === undefined ? [] : [[INT, "Own", own] as [number, string, any]]));
    const source = gffSource(make([LIST, "Items", [item("a", 1), item("b", 2), item("c", 3)]]), make([LIST, "Items", [item("a"), item("b"), item("c")]]));
    const items = (...names: string[]) => mergeGffStruct(source, make([LIST, "Items", names.map((name) => item(name))])).fields[0].childStructs
      .map((child) => [child.fields[0].value, child.fields[1]?.value]);
    expect(items("b", "c")).toEqual([["b", 2], ["c", 3]]);
    expect(items("c", "a", "new", "b")).toEqual([["c", 3], ["a", 1], ["new", undefined], ["b", 2]]);
  });

  test("an unedited struct is the same struct", () => {
    const original = make([BYTE, "A", 1], [FLOAT, "Unknown", 0.5]);
    expect(sameGffStruct(mergeGffStruct(gffSource(original, make([INT, "A", 1])), make([INT, "A", 1])), original)).toBe(true);
  });
});
