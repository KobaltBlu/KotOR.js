import { describe, expect, test, jest } from "@jest/globals";

// The project lists paths from its root, whichever folder is read.
const tree: Record<string, string[]> = {
  "": ["blueprints", "module.ifo", ".forge"],
  "blueprints": ["blueprints/footlker001.utp", "blueprints/alert.uts"],
  ".forge": [".forge/room-sources.json"],
};

jest.mock("@apps/forge/ProjectFileSystem", () => ({
  ProjectFileSystem: {
    hasRoot: () => true,
    readdir: jest.fn(async (dir: string) => tree[dir] ?? []),
    isDirectory: jest.fn(async (path: string) => path in tree),
  },
}));

jest.mock("@apps/forge/KotOR", () => {
  const { ResourceTypes } = jest.requireActual("@core/resource/ResourceTypes") as typeof import("@core/resource/ResourceTypes");
  return { ResourceTypes, KEYManager: { Key: { keys: [] as unknown[] } } };
});

import { AssetIndexService } from "@apps/forge/module-editor/assets/AssetIndexService";

describe("asset index", () => {
  test("keeps project paths as the project gives them", async () => {
    const index = new AssetIndexService();
    const snapshot = await index.rebuild();
    const paths = snapshot.entries.map((entry) => entry.path).sort();
    expect(paths).toEqual(["blueprints/alert.uts", "blueprints/footlker001.utp"]);
  });
});
