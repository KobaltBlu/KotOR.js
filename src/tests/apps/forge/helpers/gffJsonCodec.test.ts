import { describe, expect, test } from "@jest/globals";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { createDefaultField, gffFieldTypeOptions, gffFromDocumentJson, gffToDocumentJson, parseGffDocumentJson } from "@apps/forge/helpers/gffJsonCodec";
import { GFFObject } from "@core/resource/GFFObject";

/** JSON that would put something else in the file than it says is refused, naming the field. */

const doc = (...fields: unknown[]) => JSON.stringify({ fileType: "UTI ", fileVersion: "V3.2", root: { type: -1, fields } });
const field = (type: GFFDataType, value: unknown) => () => parseGffDocumentJson(doc({ label: "Cost", type, value }));

describe("importing GFF JSON", () => {
  test("every type that is exported comes back", () => {
    const gff = new GFFObject();
    gff.FileType = "UTI ";
    gffFieldTypeOptions().forEach(({ type }, i) => gff.RootNode.addField(createDefaultField(type, `F${i}`)));
    const json = JSON.stringify(gffToDocumentJson(gff));
    expect(JSON.stringify(gffToDocumentJson(gffFromDocumentJson(parseGffDocumentJson(json))))).toBe(json);
  });

  test("numbers that don't fit are refused", () => {
    expect(field(GFFDataType.BYTE, 999)).toThrow("Cost is 999, and needs a whole number from 0 to 255.");
    expect(field(GFFDataType.BYTE, "7")).toThrow(/^Cost is "7"/);
    expect(field(GFFDataType.INT, 1.5)).toThrow(/^Cost/);
    expect(field(GFFDataType.FLOAT, "big")).toThrow(/^Cost/);
    expect(field(GFFDataType.DWORD64, "18446744073709551616")).toThrow(/^Cost/);
    expect(field(GFFDataType.INT64, "-5")).not.toThrow();
    expect(field(GFFDataType.VOID, "xyz")).toThrow(/^Cost/);
    expect(field(GFFDataType.VECTOR, { x: "1" })).toThrow(/^Cost/);
    expect(field(GFFDataType.CEXOLOCSTRING, "hello")).toThrow(/^Cost/);
  });

  test("a field deep in the file is named by its path", () => {
    const list = { label: "Items", type: GFFDataType.LIST, structs: [{ type: 0, fields: [] }, { type: 1, fields: [{ label: "Slot", type: GFFDataType.WORD, value: -1 }] }] };
    expect(() => parseGffDocumentJson(doc(list))).toThrow("Items[1].Slot is -1");
  });

  test("so are types and shapes no file has", () => {
    expect(field(99 as GFFDataType, 1)).toThrow("Cost has the type 99");
    expect(() => parseGffDocumentJson('{"fileType":"UTI "}')).toThrow('no "root"');
    expect(() => parseGffDocumentJson(doc({ type: 0, value: 1 }))).toThrow('Field 1 of the root has no "label"');
  });
});
