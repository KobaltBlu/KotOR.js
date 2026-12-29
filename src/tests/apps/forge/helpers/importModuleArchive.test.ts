import { beforeAll, describe, expect, jest, test } from "@jest/globals";
import { loadEditors } from "@/tests/apps/forge/editors/editorHarness";

/** Files that could not be written are a failed import, not a quiet one. */

let KotOR: any;
let importModuleArchive: typeof import("@apps/forge/helpers/importModuleArchive").importModuleArchive;
beforeAll(() => {
  KotOR = loadEditors().KotOR;
  ({ importModuleArchive } = require("@apps/forge/helpers/importModuleArchive"));
}, 180000);

const archive = (): Uint8Array => {
  const { ERFObject, GFFObject, GFFField, GFFDataType, ResourceTypes } = KotOR;
  const ifo = new GFFObject();
  ifo.FileType = "IFO ";
  ifo.RootNode.addField(new GFFField(GFFDataType.RESREF, "Mod_Entry_Area", "m01aa"));
  const erf = new ERFObject();
  erf.inMemory = true;
  erf.header.fileType = "MOD ";
  erf.header.fileVersion = "V1.0";
  erf.addResource("module", ResourceTypes.ifo, ifo.getExportBuffer());
  ["a", "b", "c", "d"].forEach((name) => erf.addResource(name, ResourceTypes.txt, new Uint8Array([1])));
  return erf.getExportBuffer();
};
const run = (writeFile: (path: string) => Promise<boolean>) => importModuleArchive({
  buffer: archive(), filename: "test.mod", exists: async () => false, writeFile,
});

describe("importing a module", () => {
  test("every file written is a success", async () => {
    const result = await run(async () => true);
    expect(result.ok).toBe(true);
    expect(result.reason).toBeUndefined();
    expect(result.written).toHaveLength(5);
  });

  test("files that could not be written are named", async () => {
    const report = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await run(async (path) => {
      if (path === "a.txt") throw new Error("disk full");
      return path === "module.ifo";
    });
    report.mockRestore();
    expect(result.ok).toBe(false);
    expect(result.written).toEqual(["module.ifo"]);
    expect(result.reason).toContain("4 of the module's 5 files");
    expect(result.reason).toContain("and 1 more");
  });

  test("files the project has are asked about before anything is written", async () => {
    const write = jest.fn(async () => true);
    const options = { buffer: archive(), filename: "test.mod", exists: async (path: string) => path === "b.txt", writeFile: write };
    const result = await importModuleArchive(options);
    expect(result).toMatchObject({ ok: false, needsOverwrite: true, written: [] });
    expect(result.reason).toContain("one of these files: b.txt");
    expect(write).not.toHaveBeenCalled();
    expect((await importModuleArchive({ ...options, overwriteExisting: true })).written).toHaveLength(5);
  });

  test("files of a type that isn't known are told of", async () => {
    const { ERFObject, ResourceTypes } = KotOR;
    const erf = new ERFObject();
    erf.inMemory = true;
    erf.header.fileType = "ERF ";
    erf.header.fileVersion = "V1.0";
    erf.addResource("a", ResourceTypes.txt, new Uint8Array([1]));
    erf.addResource("odd", 54321, new Uint8Array([1]));
    const result = await importModuleArchive({
      buffer: archive(), companions: [erf.getExportBuffer()], filename: "test.mod", exists: async () => false, writeFile: async () => true,
    });
    expect(result.ok).toBe(true);
    expect(result.warnings.join()).toContain("odd (type 54321)");
  });
});
