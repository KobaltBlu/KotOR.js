import { describe, expect, test, jest } from "@jest/globals";

jest.mock("@apps/forge/ProjectFileSystem", () => ({
  ProjectFileSystem: {
    hasRoot: () => true,
    readdir: jest.fn(async () => ["scripts/m80_en.nss", "ncs/m80_en.ncs", "other/old_hb.ncs", "Notes.txt"]),
    exists: jest.fn(async () => true),
    mkdir: jest.fn(async () => true),
    writeFile: jest.fn(async () => true),
  },
}));
jest.mock("@apps/forge/KotOR", () => ({
  ResourceTypes: { ncs: 2010 },
  ResourceLoader: {
    loadResource: jest.fn(async (_type: number, resref: string) => {
      if (resref === "k_def_spawn01") return new Uint8Array([1]);
      throw new Error("not found");
    }),
  },
}));

import {
  indexProjectScripts,
  locateScript,
  scriptEventLabel,
  scriptSlotsOf,
  scriptTemplate,
  suggestScriptResRef,
} from "@apps/forge/module-editor/moduleScripts";

describe("module scripts", () => {
  test("finds an object's script slots and names their events", () => {
    const creature = { tag: "x", scriptHeartbeat: "k_hb", scriptOnNotice: "", onUsed: "", onlyField: 3, scale: "1" };
    expect(scriptSlotsOf(creature)).toEqual([
      { property: "scriptHeartbeat", label: "OnHeartbeat" },
      { property: "scriptOnNotice", label: "OnNotice" },
      { property: "onUsed", label: "OnUsed" },
    ]);
    expect(scriptEventLabel("onUserDefined")).toBe("OnUserDefined");
    expect(scriptEventLabel("scriptDialogu")).toBe("OnDialogue");
  });

  test("suggests a ResRef of at most 16 characters", () => {
    expect(suggestScriptResRef("m80aa", "OnEnter")).toBe("m80aa_en");
    expect(suggestScriptResRef("Very Long-Owner Name", "OnHeartbeat")).toBe("verylongowner_hb");
    expect(suggestScriptResRef("verylongownername", "OnUserDefined").length).toBeLessThanOrEqual(16);
  });

  test("templates fit the event", () => {
    expect(scriptTemplate("OnEnter", "a_en")).toContain("GetEnteringObject()");
    expect(scriptTemplate("OnUserDefined", "a_ud")).toContain("GetUserDefinedEventNumber()");
    expect(scriptTemplate("OnSomething", "a_x")).toContain("void main()");
  });

  test("locates scripts in the project, then the game", async () => {
    const project = await indexProjectScripts();
    expect(project.nss.get("m80_en")).toBe("scripts/m80_en.nss");
    expect(project.ncs.get("old_hb")).toBe("other/old_hb.ncs");
    expect(await locateScript("M80_EN", project)).toBe("project");
    expect(await locateScript("old_hb", project)).toBe("project");
    expect(await locateScript("k_def_spawn01", project)).toBe("game");
    expect(await locateScript("nope", project)).toBe("missing");
  });
});
