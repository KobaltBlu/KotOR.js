/**
 * @jest-environment node
 *
 * Volumetric fog: off by default, toggled by the Graphics Options INI key,
 * with slices spaced to just past the fog's far distance; the menu checkbox
 * joins the pad order right after the control it is placed under.
 */
import { describe, expect, it } from "@jest/globals";
import { createShaderComposer, createVolumetricFogSettings, shaderSources, volumetricRange, VOLUMETRIC_NEAR } from "@gpu";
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
