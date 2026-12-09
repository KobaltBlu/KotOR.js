import { describe, expect, test } from "@jest/globals";
import { areColor, areaLook, areaLookFor, type AreaLookFields } from "@apps/forge/module-editor/areaLook";

const area: AreaLookFields = {
  dynamicAmbientColor: 0x00101010,
  sunAmbientColor: 0x00203040,
  sunDiffuseColor: 0x00ffffff,
  sunFogColor: 0x00ff0000,
  sunFogOn: true,
  sunFogNear: 10,
  sunFogFar: 80,
  moonAmbientColor: 0x00000020,
  moonDiffuseColor: 0x00804040,
  moonFogColor: 0x00000080,
  moonFogOn: false,
  moonFogNear: 5,
  moonFogFar: 40,
  isNight: false,
};

describe("area look", () => {
  test("ARE colours are 0x00BBGGRR", () => {
    expect(areColor(0x000000ff)).toEqual({ r: 1, g: 0, b: 0 });
    expect(areColor(0x00ff0000)).toEqual({ r: 0, g: 0, b: 1 });
  });

  test("day adds the sun's ambient to the scene ambient and uses the sun's fog", () => {
    const look = areaLook(area, false);
    expect(look.ambient.r).toBeCloseTo((0x10 + 0x40) / 255);
    expect(look.ambient.b).toBeCloseTo((0x10 + 0x20) / 255);
    expect(look.fog).toEqual({ enabled: true, color: { r: 0, g: 0, b: 1 }, near: 10, far: 80 });
    expect(look.clearColor).toEqual(look.fog.color);
  });

  test("night uses the moon", () => {
    const look = areaLook(area, true);
    expect(look.sun.r).toBeCloseTo(0x40 / 255);
    expect(look.sun.b).toBeCloseTo(0x80 / 255);
    expect(look.fog.enabled).toBe(false);
    expect(look.fog.far).toBe(40);
  });

  test("editor mode keeps the editor's lighting", () => {
    expect(areaLookFor(area, "editor")).toBeNull();
    expect(areaLookFor(undefined, "day")).toBeNull();
    expect(areaLookFor(area, "day")).not.toBeNull();
  });
});
