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

import { ForgeTrigger } from "@apps/forge/module-editor/ForgeTrigger";
import { CExoLocString } from "@core/resource/CExoLocString";
import { transitionTargetsFromGit } from "@apps/forge/module-editor/moduleTransitions";
import { GFFStruct } from "@core/resource/GFFStruct";

describe("area transition triggers", () => {
  /** A trigger as a shipped GIT places it: its own tag and a transition to another module. */
  function transitionTrigger(): ForgeTrigger {
    const source = new ForgeTrigger();
    source.templateResRef = "to14bw";
    source.tag = "to14bw";
    source.linkedTo = "from14aw";
    source.linkedToFlags = 2;
    source.linkedToModule = "danm14ab";
    const name = new CExoLocString(-1);
    name.addSubString("Dantooine Courtyard", 0);
    source.transitionDestin = name;
    const trigger = new ForgeTrigger();
    trigger.setGITInstance(source.getGITInstance());
    trigger.hasInstanceValues = true;
    return trigger;
  }

  test("the GIT keeps where a trigger leads", () => {
    const trigger = transitionTrigger();
    expect(trigger.tag).toBe("to14bw");
    expect(trigger.linkedTo).toBe("from14aw");
    expect(trigger.linkedToFlags).toBe(2);
    expect(trigger.linkedToModule).toBe("danm14ab");
    expect(trigger.transitionDestin.getValue()).toBe("Dantooine Courtyard");
  });

  test("a blueprint reload doesn't clear it", async () => {
    const trigger = transitionTrigger();
    const utt = new GFFObject();
    utt.FileType = "UTT ";
    utt.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, "Tag", "generic_trigger"));
    utt.RootNode.addField(new GFFField(GFFDataType.INT, "Type", 1));
    (trigger as any).resolveTemplateBuffer = async () => utt.getExportBuffer();
    await trigger.loadBlueprint();
    expect(trigger.tag).toBe("to14bw");
    expect(trigger.linkedToModule).toBe("danm14ab");
    expect(trigger.linkedTo).toBe("from14aw");
    expect(trigger.t_type).toBe(1);
  });

  test("a module's doors and waypoints are read as targets", () => {
    const git = new GFFObject();
    const doors = git.RootNode.addField(new GFFField(GFFDataType.LIST, "Door List"))!;
    const waypoints = git.RootNode.addField(new GFFField(GFFDataType.LIST, "WaypointList"))!;
    const door = new GFFStruct(8);
    door.addField(new GFFField(GFFDataType.CEXOSTRING, "Tag", "dan14_door"));
    doors.addChildStruct(door);
    const wp = new GFFStruct(5);
    wp.addField(new GFFField(GFFDataType.CEXOSTRING, "Tag", "from14aw"));
    waypoints.addChildStruct(wp);
    const blank = new GFFStruct(5);
    blank.addField(new GFFField(GFFDataType.CEXOSTRING, "Tag", ""));
    waypoints.addChildStruct(blank);
    expect(transitionTargetsFromGit(new GFFObject(git.getExportBuffer()))).toEqual([
      { tag: "dan14_door", kind: "door" },
      { tag: "from14aw", kind: "waypoint" },
    ]);
  });
});
