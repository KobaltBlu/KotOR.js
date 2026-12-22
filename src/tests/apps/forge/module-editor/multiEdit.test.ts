import { describe, expect, it } from "@jest/globals";
import { nearlyEqual, offsetAll, sharedDefinitions, sharedValue } from "@apps/forge/module-editor/multiEdit";

describe("sharedValue", () => {
  it("reports one value when every object agrees", () => {
    expect(sharedValue([{ tag: "a" }, { tag: "a" }], (o) => o.tag)).toEqual({ value: "a", mixed: false });
  });

  it("reports mixed values, keeping the first", () => {
    expect(sharedValue([{ tag: "a" }, { tag: "b" }], (o) => o.tag)).toEqual({ value: "a", mixed: true });
  });

  it("compares numbers at single precision when asked", () => {
    const objects = [{ z: 59.15755844116211 }, { z: 59.157558 }];
    expect(sharedValue(objects, (o) => o.z).mixed).toBe(true);
    expect(sharedValue(objects, (o) => o.z, nearlyEqual).mixed).toBe(false);
  });

  it("is empty for no objects", () => {
    expect(sharedValue([], () => 1)).toEqual({ value: undefined, mixed: false });
  });
});

describe("sharedDefinitions", () => {
  const key = (d: { name: string }) => d.name;
  it("keeps the fields every list has, in the first list's order", () => {
    const door = [{ name: "position" }, { name: "rotation" }, { name: "tag" }, { name: "linkedTo" }];
    const waypoint = [{ name: "tag" }, { name: "position" }, { name: "rotation" }, { name: "mapNote" }];
    const sound = [{ name: "position" }, { name: "generatedType" }];
    expect(sharedDefinitions([door, waypoint], key).map(key)).toEqual(["position", "rotation", "tag"]);
    expect(sharedDefinitions([door, waypoint, sound], key).map(key)).toEqual(["position"]);
  });

  it("is empty for no lists", () => {
    expect(sharedDefinitions([], key)).toEqual([]);
  });
});

describe("offsetAll", () => {
  it("moves every value by the first one's change", () => {
    expect(offsetAll([1, 4, -2], 1.5)).toEqual([1.5, 4.5, -1.5]);
    expect(offsetAll([], 3)).toEqual([]);
  });
});
