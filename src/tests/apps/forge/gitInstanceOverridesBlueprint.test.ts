import { describe, expect, test, jest } from "@jest/globals";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFField } from "@core/resource/GFFField";

jest.mock("@apps/forge/ProjectFileSystem", () => ({
  ProjectFileSystem: {
    hasRoot: () => false,
    readFile: jest.fn(),
    writeFile: jest.fn(),
    readdir: jest.fn(async () => []),
    exists: jest.fn(async () => false),
  },
}));
jest.mock("@apps/forge/states/ForgeState", () => ({
  ForgeState: {
    project: undefined as unknown,
    getProject: (): unknown => undefined,
  },
}));

jest.mock("@apps/forge/KotOR", () => {
  const { GFFObject } = jest.requireActual("@core/resource/GFFObject") as typeof import("@core/resource/GFFObject");
  const { GFFField } = jest.requireActual("@core/resource/GFFField") as typeof import("@core/resource/GFFField");
  const { GFFStruct } = jest.requireActual("@core/resource/GFFStruct") as typeof import("@core/resource/GFFStruct");
  const { GFFDataType } = jest.requireActual("@core/enums/resource/GFFDataType") as typeof import("@core/enums/resource/GFFDataType");
  const { CExoLocString } = jest.requireActual("@core/resource/CExoLocString") as typeof import("@core/resource/CExoLocString");
  const { ApplicationProfile } = jest.requireActual("@core/utility/ApplicationProfile") as typeof import("@core/utility/ApplicationProfile");
  const { GameEngineType } = jest.requireActual("@core/enums/engine/GameEngineType") as typeof import("@core/enums/engine/GameEngineType");
  const { ModuleCreatureArmorSlot } = jest.requireActual("@core/enums/module/ModuleCreatureArmorSlot") as typeof import("@core/enums/module/ModuleCreatureArmorSlot");
  const { ResourceTypes } = jest.requireActual("@core/resource/ResourceTypes") as typeof import("@core/resource/ResourceTypes");
  const Gpu = jest.requireActual("@gpu");
  return {
    Gpu,
    GFFObject,
    GFFField,
    GFFStruct,
    GFFDataType,
    CExoLocString,
    ApplicationProfile,
    GameEngineType,
    ModuleCreatureArmorSlot,
    ResourceTypes,
  };
});

import { ForgeDoor } from "@apps/forge/module-editor/ForgeDoor";

/** A door template with its own tag, link and Static flag. */
function doorTemplate(): Uint8Array {
  const utd = new GFFObject();
  utd.FileType = "UTD ";
  utd.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, "Tag", "generic_door"));
  utd.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, "LinkedTo", ""));
  utd.RootNode.addField(new GFFField(GFFDataType.BYTE, "LinkedToFlags", 0));
  utd.RootNode.addField(new GFFField(GFFDataType.BYTE, "Static", 1));
  return utd.getExportBuffer();
}

/** A door as a module's GIT places it: a generic template with a tag and link of its own. */
function doorFromGIT(): ForgeDoor {
  const source = new ForgeDoor();
  source.templateResRef = "sw_door_generic";
  source.tag = "tar02_door01";
  (source as any).linkedTo = "tar02_wp_exit";
  (source as any).linkedToFlags = 2;
  const door = new ForgeDoor();
  door.setGITInstance(source.getGITInstance());
  door.hasInstanceValues = true;
  return door;
}

function useTemplate(door: ForgeDoor, buffer: Uint8Array): void {
  (door as any).resolveTemplateBuffer = async () => buffer;
}

describe("GIT instance values over the blueprint", () => {
  test("a door read from the GIT keeps its own tag and link", async () => {
    const door = doorFromGIT();
    useTemplate(door, doorTemplate());
    await door.loadBlueprint();

    expect(door.tag).toBe("tar02_door01");
    expect((door as any).linkedTo).toBe("tar02_wp_exit");
    expect((door as any).linkedToFlags).toBe(2);
    // Fields the GIT does not hold still come from the blueprint.
    expect((door as any).static).toBeTruthy();
  });

  test("its saved GIT instance keeps them after a blueprint reload", async () => {
    const door = doorFromGIT();
    useTemplate(door, doorTemplate());
    await door.loadBlueprint();
    door.tag = "tar02_door01_renamed";
    await door.loadBlueprint();

    const instance = door.getGITInstance();
    expect(instance.getFieldByLabel("Tag").getValue()).toBe("tar02_door01_renamed");
    expect(instance.getFieldByLabel("LinkedTo").getValue()).toBe("tar02_wp_exit");
  });

  test("a newly placed door takes its tag from the blueprint", async () => {
    const door = new ForgeDoor();
    door.templateResRef = "sw_door_generic";
    useTemplate(door, doorTemplate());
    await door.loadBlueprint();

    expect(door.tag).toBe("generic_door");
    expect(door.hasInstanceValues).toBe(true);
  });
});
