import { mergeItems } from "@apps/forge/helpers/mergeItems";

describe("mergeItems", () => {
  it("prefers the project's copy of an item, then Override's, and lists them first", () => {
    const merged = mergeItems(
      [{ resref: "g_blade", from: "game" }, { resref: "g_gun", from: "game" }],
      [{ resref: "G_GUN", from: "override" }],
      [{ resref: "my_blade", from: "project" }, { resref: "G_Blade", from: "project" }],
    );
    expect(merged.map((item) => `${item.resref}:${item.from}`)).toEqual([
      "my_blade:project", "G_Blade:project", "G_GUN:override",
    ]);
  });
});
