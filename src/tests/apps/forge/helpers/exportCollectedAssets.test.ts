/** @jest-environment node */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

jest.mock("@apps/forge/states/ForgeState", () => ({ ForgeState: {} }));
jest.mock("@apps/forge/states/modal/ModalExtractionResultsState", () => ({}));
jest.mock("@apps/forge/states/modal/ModalExtractionProgressState", () => ({}));
jest.mock("@apps/forge/helpers/BrowserFiles", () => ({ canPickFolders: () => true }));
jest.mock("@apps/forge/KotOR", () => ({
  ResourceTypes: { tga: 3, txi: 2022 },
  TextureLoader: { tpcLoader: { prefersTPC: async () => true, findTPC: async () => ({ buffer: new Uint8Array([7]) }) } },
}));

import { exportCollectedAssets } from "@apps/forge/helpers/AssetExtraction";

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "forge-export-")); });
afterEach(() => { fs.rmSync(dir, { recursive: true }); });

test("files already there are left, and written over when asked", async () => {
  const run = (replace?: Set<string>) => exportCollectedAssets(
    new Set(["door"]), new Set(["wall", "floor"]), { type: "electron", path: dir } as any,
    async () => ({ mdl: new Uint8Array([1]), mdx: new Uint8Array([2]) }), undefined, replace,
  );
  const read = (name: string) => [...fs.readFileSync(path.join(dir, name))];
  fs.writeFileSync(path.join(dir, "door.mdl"), "old");
  fs.writeFileSync(path.join(dir, "wall.tpc"), "old");

  const first = await run();
  expect(first.skippedFiles.sort()).toEqual(["door.mdl", "wall.tpc"]);
  expect(first.exportedFiles.sort()).toEqual(["door.mdx", "floor.tpc"]);
  expect(read("wall.tpc")).toHaveLength(3);

  fs.writeFileSync(path.join(dir, "floor.tpc"), "mine");
  const second = await run(new Set(first.skippedFiles));
  expect(second).toEqual({ exportedFiles: ["door.mdl", "wall.tpc"], skippedFiles: [], failedFiles: [] });
  expect([read("door.mdl"), read("wall.tpc")]).toEqual([[1], [7]]);
  expect(read("floor.tpc")).toHaveLength(4);
});
