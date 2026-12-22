import { describe, expect, test } from "@jest/globals";
import { mergeBlueprintCatalog } from "@apps/forge/helpers/blueprintCatalog";

describe("blueprint catalog", () => {
  test("a blueprint shows once, from the source the game reads first", () => {
    const merged = mergeBlueprintCatalog([
      { source: "game", entries: [{ resref: "footlker001" }, { resref: "plc_chest" }, { resref: "end_locker" }] },
      { source: "module", entries: [{ resref: "end_locker", modules: ["end_m01aa"] }, { resref: "end_pod", modules: ["end_m01aa", "end_m01ab"] }] },
      { source: "override", entries: [{ resref: "plc_chest", path: "Override/plc_chest.utp" }] },
      { source: "project", entries: [{ resref: "footlker001", path: "blueprints/footlker001.utp" }] },
    ]);
    const bySource = Object.fromEntries(merged.map((entry) => [entry.resref, entry.source]));
    expect(bySource).toEqual({ footlker001: "project", plc_chest: "override", end_locker: "module", end_pod: "module" });
    expect(merged.find((entry) => entry.resref === "end_pod")?.modules).toEqual(["end_m01aa", "end_m01ab"]);
  });
});
