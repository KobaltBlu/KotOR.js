import { beforeEach, describe, expect, jest, test } from "@jest/globals";

let project: Record<string, string> = {};
jest.mock("@apps/forge/KotOR", () => ({}));
jest.mock("@apps/forge/ProjectFileSystem", () => ({
  ProjectFileSystem: {
    hasRoot: () => true,
    modifiedTime: async () => 1000,
    readdir: async () => Object.keys(project),
    readFile: async (path: string) => {
      if (!(path in project)) throw new Error(`no ${path}`);
      return new TextEncoder().encode(project[path]);
    },
  },
}));
jest.mock("@apps/forge/helpers/exportProjectModule", () => ({ modulePackFilename: () => "" }));
jest.mock("@apps/forge/module-editor/moduleTransitions", () => ({}));
jest.mock("@apps/forge/module-editor/moduleScripts", () => ({}));
jest.mock("@apps/forge/module-editor/blueprints/blueprintClone", () => ({}));
jest.mock("@apps/forge/module-editor/room/roomLinks", () => ({ linkRooms: () => [] as unknown[] }));

import { ModuleValidationService } from "@apps/forge/module-editor/validation/ModuleValidationService";

beforeEach(() => { project = {}; });

describe("module checks", () => {
  test("a script that is only there to be included needs no compiled copy", async () => {
    project = {
      "scripts/Inc_Tools.nss": "// void main() is elsewhere\nint Twice(int n) { return n * 2; }",
      "scripts/k_run.nss": "void main() {}",
      "scripts/k_done.nss": "void main() {}",
      "scripts/k_done.ncs": "x",
    };
    const issues: any[] = [];
    const entries = Object.keys(project);
    await (new ModuleValidationService() as any).validateScripts(entries, new Set(entries.map((e) => e.toLowerCase())), issues);
    const said = JSON.stringify(issues);
    expect(said).toContain("k_run");
    expect(said).not.toContain("inc_tools");
    expect(said).not.toContain("k_done");
  });

  test("a trigger or encounter with too few corners is reported", () => {
    const service = new ModuleValidationService() as any;
    const object = (tag: string, corners?: number) => ({
      tag, templateResRef: "t", getEditorName: () => tag,
      ...(corners === undefined ? {} : { vertices: Array.from({ length: corners }, () => ({ x: 0, y: 0, z: 0 })) }),
    });
    service.collectObjects = () => [object("line", 2), object("none", 0), object("fine", 3), object("door")];
    const issues: any[] = [];
    try { service.validateArea({}, issues); } catch { /* the checks after this one need a whole area */ }
    expect(issues.filter((issue) => issue.category === "geometry").map((issue) => issue.objectTag)).toEqual(["line", "none"]);
  });

  test("asked again while checking, it checks again", async () => {
    const service = new ModuleValidationService();
    const [first, second] = await Promise.all([service.validateModule(undefined as any), service.validateModule(undefined as any)]);
    expect(second).not.toBe(first);
  });
});
