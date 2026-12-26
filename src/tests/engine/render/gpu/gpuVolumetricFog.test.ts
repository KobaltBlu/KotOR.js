/**
 * @jest-environment node
 *
 * Volumetric fog: off by default, toggled by the Graphics Options INI key,
 * with slices spaced to just past the fog's far distance; the menu checkbox
 * joins the pad order right after the control it is placed under.
 */
import { describe, expect, it } from "@jest/globals";
import { createShaderComposer, createVolumetricFogSettings, GLOW_GROUP_FLOATS, GLOW_LIGHT_GROUPS, packGlowLights, shaderSources, volumetricRange, VOLUMETRIC_NEAR } from "@gpu";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { getGuiMoveTo, insertGuiMoveToBelow } from "@engine/gui/guiLayoutEdit";
import { INI_VOLUMETRIC_FOG, volumetricFogEnabled } from "@engine/render/gpu/volumetricFogOption";

function ini(values: Record<string, unknown>) {
  return { getProperty: (key: string) => values[key] };
}

function control(id: number, up: number, down: number): GFFStruct {
  const struct = new GFFStruct(0);
  struct.addField(new GFFField(GFFDataType.INT, "ID", id));
  const moveTo = new GFFField(GFFDataType.STRUCT, "MOVETO");
  const dirs = new GFFStruct(0);
  for(const [label, value] of [["UP", up], ["DOWN", down], ["LEFT", -1], ["RIGHT", -1]] as const){
    dirs.addField(new GFFField(GFFDataType.INT, label, value));
  }
  moveTo.addChildStruct(dirs);
  struct.addField(moveTo);
  return struct;
}

describe("volumetric fog", () => {
  it("is off by default and follows the INI key", () => {
    expect(createVolumetricFogSettings().enabled).toBe(false);
    expect(volumetricFogEnabled(ini({}))).toBe(false);
    expect(volumetricFogEnabled(null)).toBe(false);
    expect(volumetricFogEnabled(ini({ [INI_VOLUMETRIC_FOG]: 0 }))).toBe(false);
    expect(volumetricFogEnabled(ini({ [INI_VOLUMETRIC_FOG]: "0" }))).toBe(false);
    expect(volumetricFogEnabled(ini({ [INI_VOLUMETRIC_FOG]: 1 }))).toBe(true);
    expect(volumetricFogEnabled(ini({ [INI_VOLUMETRIC_FOG]: "1" }))).toBe(true);
  });

  it("spaces slices from the near edge to a quarter past the fog's far", () => {
    const [near, far, logRange] = volumetricRange(200);
    expect(near).toBe(VOLUMETRIC_NEAR);
    expect(far).toBe(250);
    expect(logRange).toBeCloseTo(Math.log(250 / VOLUMETRIC_NEAR), 10);
    expect(volumetricRange(0)[1]).toBeGreaterThan(VOLUMETRIC_NEAR);
  });

  it("composes the inject and integrate entry points", () => {
    const source = createShaderComposer().compose(shaderSources.volumetricFog);
    expect(source).toContain("fn cs_inject");
    expect(source).toContain("fn cs_integrate");
    expect(source).toContain("struct ShadowData");
  });

  it("gathers the lights that glow in fours, in order", () => {
    const light = (n: number, quadratic: number, ambientOnly = 0) => [n, n + 0.1, n + 0.2, quadratic, n + 0.3, n + 0.4, n + 0.5, ambientOnly];
    const kept = [1, 2, 3, 4, 5].map((n) => light(n, 0.08));
    // A sun (no attenuation), a light reaching past 60 m and an ambient-only one stay out.
    const all = [light(90, 0), kept[0], kept[1], light(91, 0.0069), kept[2], light(92, 1, 1), kept[3], kept[4]];
    const out = new Float32Array(3 * GLOW_GROUP_FLOATS).fill(7);
    expect(packGlowLights({ count: all.length, records: Float32Array.from(all.flat()) }, out)).toBe(2);
    const read = (i: number) => [0, 1, 2, 3, 4, 5, 6].map((c) => out[(i >> 2) * GLOW_GROUP_FLOATS + c * 4 + (i & 3)]);
    kept.forEach((l, i) => expect(read(i)).toEqual([...Float32Array.from(l.slice(0, 7))]));
    // The rest of the last group is black, whatever was there before.
    for (const i of [5, 6, 7]) expect(read(i)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(packGlowLights({ count: 0, records: new Float32Array(0) }, out)).toBe(0);
  });

  it("keeps to the room there is, which the shader and a uniform buffer agree on", () => {
    const records = Float32Array.from(Array.from({ length: 9 }, () => [0, 0, 0, 1, 1, 1, 1, 0]).flat());
    expect(packGlowLights({ count: 9, records }, new Float32Array(2 * GLOW_GROUP_FLOATS))).toBe(2);
    expect(shaderSources.volumetricFog).toContain(`const GLOW_LIGHT_GROUPS = ${GLOW_LIGHT_GROUPS};`);
    expect(GLOW_LIGHT_GROUPS * GLOW_GROUP_FLOATS * 4).toBeLessThanOrEqual(65536);
  });

  it("inserts a control below another in the pad order", () => {
    const gff = new GFFObject();
    const list = new GFFField(GFFDataType.LIST, "CONTROLS");
    gff.RootNode.addField(list);
    const a = control(1, 3, 2), b = control(2, 1, 3), c = control(3, 2, 1), added = control(9, -1, -1);
    for(const s of [a, b, c, added]) list.addChildStruct(s);
    insertGuiMoveToBelow(gff, added, b);
    expect(getGuiMoveTo(b, "DOWN")).toBe(9);
    expect(getGuiMoveTo(added, "UP")).toBe(2);
    expect(getGuiMoveTo(added, "DOWN")).toBe(3);
    expect(getGuiMoveTo(c, "UP")).toBe(9);
    expect(getGuiMoveTo(a, "DOWN")).toBe(2);
  });
});
