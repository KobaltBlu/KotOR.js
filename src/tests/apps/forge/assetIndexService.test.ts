import { describe, expect, test, jest, beforeEach } from "@jest/globals";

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
    readFile: jest.fn(async () => { throw new Error("not read in this test"); }),
  },
}));

jest.mock("@apps/forge/KotOR", () => {
  const { ResourceTypes } = jest.requireActual("@core/resource/ResourceTypes") as typeof import("@core/resource/ResourceTypes");
  return {
    ResourceTypes,
    ApplicationProfile: { GameKey: "KOTOR" },
    GameFileSystem: {
      readdir: async () => ["Override/plc_chest.utp", "Override/readme.txt"],
      readFile: async () => { throw new Error("not read in this test"); },
    },
    KEYManager: { Key: { keys: [
      { resRef: "footlker001", resType: ResourceTypes.utp },
      { resRef: "plc_chest", resType: ResourceTypes.utp },
      { resRef: "c_bantha", resType: ResourceTypes.utc },
    ] } },
    ERFManager: { ERFs: new Map() },
    RIMManager: { RIMs: new Map([["tat_m18ac_s", {
      group: "Module",
      resources: [
        { resRef: "tat18_bantha1", resType: ResourceTypes.utc },
        { resRef: "c_bantha", resType: ResourceTypes.utc },
      ],
    }]]) },
  };
});

// Favourites and recent are kept in local storage.
const stored = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = Object.assign((globalThis as { window?: object }).window ?? {}, {
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value); },
    clear: () => stored.clear(),
  },
});

import { AssetIndexService } from "@apps/forge/module-editor/assets/AssetIndexService";

describe("asset index", () => {
  beforeEach(() => window.localStorage.clear());

  test("keeps project paths as the project gives them", async () => {
    const index = new AssetIndexService();
    const snapshot = await index.rebuild();
    const paths = snapshot.entries.filter((entry) => entry.origin === "project").map((entry) => entry.path).sort();
    expect(paths).toEqual(["blueprints/alert.uts", "blueprints/footlker001.utp"]);
  });

  test("lists each blueprint once, from where the game reads it first", async () => {
    const index = new AssetIndexService();
    const { entries } = await index.rebuild();
    const origin = (ext: string, resref: string) => entries.filter((e) => e.extension === ext && e.resref === resref).map((e) => e.origin);
    expect(origin("utp", "footlker001")).toEqual(["project"]);
    expect(entries.find((e) => e.resref === "footlker001")?.replacesGame).toBe(true);
    expect(origin("utp", "plc_chest")).toEqual(["override"]);
    expect(origin("utc", "tat18_bantha1")).toEqual(["module"]);
    expect(entries.find((e) => e.resref === "tat18_bantha1")?.modules).toEqual(["tat_m18ac"]);
    // In the game's data as well as a module's archive: the game's copy.
    expect(origin("utc", "c_bantha")).toEqual(["game"]);
  });

  test("keeps favourites and recent placements between sessions", () => {
    const index = new AssetIndexService();
    index.toggleFavorite("utc", "C_Bantha");
    index.touchRecent("utp", "footlker001");
    index.touchRecent("utc", "c_bantha");
    index.touchRecent("utp", "footlker001");
    const again = new AssetIndexService();
    expect(again.isFavorite("utc", "c_bantha")).toBe(true);
    expect(again.getRecent()).toEqual(["utp:footlker001", "utc:c_bantha"]);
    again.toggleFavorite("utc", "c_bantha");
    expect(new AssetIndexService().getFavorites()).toEqual([]);
  });
});
