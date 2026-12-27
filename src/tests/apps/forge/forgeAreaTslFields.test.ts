/**
 * TSL's own area and room settings survive an edit in the module editor.
 */
import { afterEach, describe, expect, jest, test } from "@jest/globals";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";

jest.mock("@apps/forge/ProjectFileSystem", () => ({
  ProjectFileSystem: { hasRoot: () => false, readFile: jest.fn(), exists: jest.fn(async () => false) },
}));
jest.mock("@apps/forge/states/ForgeState", () => ({ ForgeState: { getProject: (): unknown => undefined } }));
jest.mock("@apps/forge/UI3DRenderer", () => ({ GroupType: {} }));
jest.mock("@apps/forge/KotOR", () => ({
  Gpu: jest.requireActual("@gpu"),
  ...(jest.requireActual("@core/resource/GFFObject") as object),
  ...(jest.requireActual("@core/resource/GFFField") as object),
  ...(jest.requireActual("@core/resource/GFFStruct") as object),
  ...(jest.requireActual("@core/enums/resource/GFFDataType") as object),
  ...(jest.requireActual("@core/resource/CExoLocString") as object),
  ...(jest.requireActual("@core/resource/ResourceTypes") as object),
  ...(jest.requireActual("@core/enums/module/ModuleCreatureArmorSlot") as object),
  ...(jest.requireActual("@engine/module/area/AreaMap") as object),
  ForgeMarker: class {},
}));

import { ForgeArea } from "@apps/forge/module-editor/ForgeArea";

const source = (tsl: boolean) => {
  const are = new GFFObject();
  are.FileType = "ARE ";
  const rooms = new GFFField(GFFDataType.LIST, "Rooms");
  for(const [name, rating] of [["001a", 2], ["001b", -1]] as const){
    const room = new GFFStruct(0);
    room.addField(new GFFField(GFFDataType.CEXOSTRING, "RoomName", name));
    if(tsl) room.addField(new GFFField(GFFDataType.INT, "ForceRating", rating));
    if(tsl) room.addField(new GFFField(GFFDataType.BYTE, "DisableWeather", 1));
    rooms.addChildStruct(room);
  }
  are.RootNode.addField(rooms);
  if(tsl){
    are.RootNode.addField(new GFFField(GFFDataType.DWORD, "Grass_Emissive", 0x203040));
    are.RootNode.addField(new GFFField(GFFDataType.BYTE, "DisableTransit", 1));
    are.RootNode.addField(new GFFField(GFFDataType.INT, "DirtyFormulaThre", 7));
  }
  return are;
};

/** Load the area, reorder its rooms, save it and read the file back. */
const edited = async (tsl: boolean) => {
  const area = new ForgeArea(new GFFObject(), source(tsl));
  await area.load().catch((): void => undefined);
  area.rooms.reverse();
  return new GFFObject(area.exportToARE().getExportBuffer()).RootNode;
};

afterEach(() => { jest.restoreAllMocks(); });

describe("saving an area", () => {
  test("keeps what only TSL has", async () => {
    for(const method of ["error", "log", "warn"] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
    const root = await edited(true);
    const value = (label: string) => root.getFieldByLabel(label)!.getValue();
    expect([value("Grass_Emissive"), value("DisableTransit"), value("DirtyFormulaThre")]).toEqual([0x203040, 1, 7]);
    const rooms = root.getFieldByLabel("Rooms")!.getChildStructs();
    expect(rooms.map((room) => ["RoomName", "ForceRating", "DisableWeather"].map((label) => room.getFieldByLabel(label)!.getValue())))
      .toEqual([["001b", -1, 1], ["001a", 2, 1]]);
  });

  test("adds none of it to a KotOR area", async () => {
    for(const method of ["error", "log", "warn"] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
    const root = await edited(false);
    expect(root.hasField("Grass_Emissive")).toBe(false);
    expect(root.getFieldByLabel("Rooms")!.getChildStructs()[0].hasField("ForceRating")).toBe(false);
  });
});
