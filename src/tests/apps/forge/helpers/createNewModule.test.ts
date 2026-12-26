import { beforeAll, expect, jest, test } from "@jest/globals";
import { loadEditors } from "@/tests/apps/forge/editors/editorHarness";

let writeNewModuleFiles: typeof import("@apps/forge/helpers/createNewModule").writeNewModuleFiles;
beforeAll(async () => {
  await loadEditors();
  ({ writeNewModuleFiles } = await import("@apps/forge/helpers/createNewModule"));
});

const run = (existing: string[], overwriteExisting = false) => {
  const writeFile = jest.fn(async (_path: string, _data: Uint8Array) => true);
  const result = writeNewModuleFiles({
    moduleName: "Deck", areaResRef: "deck01", rooms: [], overwriteExisting,
    exists: async (path) => existing.includes(path), writeFile,
  });
  return { writeFile, result };
};

test("asks before replacing area files left by another module", async () => {
  const { result, writeFile } = run(["deck01.git", "deck01.lyt"]);
  const { needsOverwrite, reason } = await result;
  expect(needsOverwrite).toBe(true);
  expect(reason).toContain("deck01.git, deck01.lyt");
  expect(writeFile).not.toHaveBeenCalled();
});

test("goes ahead with none there, or once told to", async () => {
  expect((await run(["other.are"]).result).ok).toBe(true);
  expect((await run(["module.ifo", "deck01.are"], true).result).ok).toBe(true);
});
