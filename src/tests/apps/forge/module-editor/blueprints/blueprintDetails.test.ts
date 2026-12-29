import { describe, expect, test, jest } from "@jest/globals";

jest.mock("@apps/forge/KotOR", () => {
  const { GFFObject } = jest.requireActual("@core/resource/GFFObject") as typeof import("@core/resource/GFFObject");
  const { GFFField } = jest.requireActual("@core/resource/GFFField") as typeof import("@core/resource/GFFField");
  const { GFFDataType } = jest.requireActual("@core/enums/resource/GFFDataType") as typeof import("@core/enums/resource/GFFDataType");
  const datatables = new Map([["placeables", { rows: { 39: { label: "Footlocker" } } }]]);
  return { GFFObject, GFFField, GFFDataType, TwoDAManager: { datatables } };
});

import * as KotOR from "@apps/forge/KotOR";
import { blueprintDetailsOf } from "@apps/forge/module-editor/blueprints/blueprintDetails";

describe("blueprint details", () => {
  test("shows a placeable's main values and the scripts it sets", () => {
    const gff = new KotOR.GFFObject();
    const root = gff.RootNode;
    root.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, "Tag", "end_locker"));
    root.addField(new KotOR.GFFField(KotOR.GFFDataType.DWORD, "Appearance", 39));
    root.addField(new KotOR.GFFField(KotOR.GFFDataType.BYTE, "Locked", 1));
    root.addField(new KotOR.GFFField(KotOR.GFFDataType.RESREF, "OnOpen", "k_open_locker"));
    root.addField(new KotOR.GFFField(KotOR.GFFDataType.RESREF, "OnClosed", ""));
    root.addField(new KotOR.GFFField(KotOR.GFFDataType.LIST, "ItemList"));
    const details = blueprintDetailsOf(root, "utp");
    expect(details.fields).toEqual([
      { label: "Tag", value: "end_locker" },
      { label: "Appearance", value: "Footlocker (39)" },
      { label: "Locked", value: "Yes" },
      { label: "Items", value: "0" },
    ]);
    // A row the tables don't have is shown as its number.
    root.getFieldByLabel("Appearance")!.setValue(4000);
    expect(blueprintDetailsOf(root, "utp").fields).toContainEqual({ label: "Appearance", value: "4000" });
    expect(details.scripts).toEqual([{ label: "OnOpen", value: "k_open_locker" }]);
  });
});
