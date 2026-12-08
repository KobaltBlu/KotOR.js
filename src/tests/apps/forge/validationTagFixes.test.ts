import { describe, expect, test } from "@jest/globals";
import { sharesBlueprint, TAG_MAX_LENGTH, uniqueTagRenames, type TaggedObject } from "@apps/forge/module-editor/validation/tagFixes";

const obj = (tag: string, kind: string, renamable: boolean, templateResRef = ""): TaggedObject =>
  ({ tag, kind, renamable, templateResRef });

describe("duplicate tag checks", () => {
  test("creatures of one blueprint sharing its tag is the game's own pattern", () => {
    expect(sharesBlueprint([
      obj("g_gang01", "ForgeCreature", false, "g_gang01"),
      obj("g_gang01", "ForgeCreature", false, "G_GANG01"),
    ])).toBe(true);
    // Different blueprints, types or no blueprint at all are real clashes.
    expect(sharesBlueprint([obj("a", "ForgeCreature", false, "x"), obj("a", "ForgeCreature", false, "y")])).toBe(false);
    expect(sharesBlueprint([obj("a", "ForgeDoor", true, "x"), obj("a", "ForgeCreature", false, "x")])).toBe(false);
    expect(sharesBlueprint([obj("a", "ForgeWaypoint", true), obj("a", "ForgeWaypoint", true)])).toBe(false);
    // Waypoints and doors set their tag per instance: one blueprint doesn't excuse a clash.
    expect(sharesBlueprint([obj("a", "ForgeWaypoint", true, "wp"), obj("a", "ForgeWaypoint", true, "wp")])).toBe(false);
    expect(sharesBlueprint([obj("a", "ForgeCreature", false, "x")])).toBe(false);
  });

  test("renames all but the first, skipping tags already in use", () => {
    const a = obj("wp_spawn", "ForgeWaypoint", true);
    const b = obj("wp_spawn", "ForgeWaypoint", true);
    const c = obj("wp_spawn", "ForgeWaypoint", true);
    const taken = new Set(["wp_spawn", "wp_spawn_02"]);
    const renames = uniqueTagRenames([a, b, c], taken);
    expect(renames.has(a)).toBe(false);
    expect(renames.get(b)).toBe("wp_spawn_03");
    expect(renames.get(c)).toBe("wp_spawn_04");
    expect(taken.has("wp_spawn_04")).toBe(true);
  });

  test("keeps the tag on an object whose tag comes from its blueprint", () => {
    const creature = obj("guard", "ForgeCreature", false, "n_guard");
    const door = obj("guard", "ForgeDoor", true);
    const renames = uniqueTagRenames([door, creature], new Set(["guard"]));
    expect([...renames]).toEqual([[door, "guard_02"]]);
  });

  test("new tags fit the game's tag length", () => {
    const long = "x".repeat(TAG_MAX_LENGTH);
    const renames = uniqueTagRenames([obj(long, "ForgeDoor", true), obj(long, "ForgeDoor", true)], new Set([long]));
    const tag = [...renames.values()][0];
    expect(tag).toHaveLength(TAG_MAX_LENGTH);
    expect(tag.endsWith("_02")).toBe(true);
  });
});
