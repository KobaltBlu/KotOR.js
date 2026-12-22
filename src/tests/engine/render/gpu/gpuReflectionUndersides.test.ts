/**
 * @jest-environment node
 *
 * Water reflections see level meshes from below, where most have no
 * underside: the Reflection Undersides option draws them two-sided, or fills the
 * gaps with their back faces in a flat shadow colour. Both are alternate
 * bundles of the same static meshes, recorded only for the reflection pass.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Frustum, Matrix4 } from "@math";
import {
  Geometry, Material, Mesh, StaticBundles, createShaderComposer, fillsUndersides, shaderSources,
  TWO_SIDED_VARIANT, UNDERSIDE_FILL_VARIANT, type BundleRecorder,
} from "@gpu";
import {
  ENHANCED_GRAPHICS_PRESETS, INI_REFLECTION_UNDERSIDES, REFLECTION_UNDERSIDE_MODES, enhancedGraphicsValue, findEnhancedGraphicsOption,
} from "@engine/render/gpu/enhancedGraphicsOptions";

function setup() {
  let token: object = {};
  const recorded: { label: string; draws: { index: number; variant?: string }[] }[] = [];
  let current: { index: number; variant?: string }[] = [];
  const recorder: BundleRecorder = {
    drawToken: () => token,
    materialIndex: () => 0,
    touchGeometry: () => {},
    localSphere: (mesh) => mesh.geometry.computeBoundingSphere(),
    writeObject: jest.fn(),
    sortKey: () => 0,
    createEncoder: (label) => { current = []; recorded.push({ label, draws: current }); return { finish: () => ({ label }) } as unknown as GPURenderBundleEncoder; },
    recordDraw: (_e, _m, index, variant) => { current.push({ index, variant }); return "drawn"; },
  };
  const mesh = () => {
    const m = new Mesh(new Geometry().setAttribute("position", new Float32Array([0, 0, 0, 1, 1, 1]), 3), new Material());
    m.updateMatrixWorld();
    return m;
  };
  return { recorder, recorded, mesh, retoken: () => { token = {}; } };
}

/** A frustum that takes in everything. */
const everything = new Frustum().setFromProjectionMatrix(new Matrix4().makeScale(1e-6, 1e-6, 1e-6));

describe("reflection underside bundles", () => {
  it("record a variant only for the groups asked for, with its own draws", () => {
    const { recorder, recorded, mesh } = setup();
    const bundles = new StaticBundles();
    bundles.sync(new Map([["a", [mesh(), mesh()]], ["b", [mesh()]]]), recorder);
    bundles.record(recorder, [1]);
    recorded.length = 0;
    bundles.recordVariant(UNDERSIDE_FILL_VARIANT, recorder, [1], new Set(["a"]));
    expect(recorded).toHaveLength(1);
    expect(recorded[0].label).toBe(`bundle:a:${UNDERSIDE_FILL_VARIANT}`);
    expect(recorded[0].draws).toEqual([{ index: 0, variant: UNDERSIDE_FILL_VARIANT }, { index: 1, variant: UNDERSIDE_FILL_VARIANT }]);
    expect(bundles.visibleVariant(UNDERSIDE_FILL_VARIANT, everything, new Set(["a", "b"]))).toHaveLength(1);
    // The main bundles are not the variant's.
    expect(bundles.visible(everything)).toHaveLength(2);
  });

  it("re-record a variant only when its meshes' draw state or the shared resources change", () => {
    const { recorder, recorded, mesh, retoken } = setup();
    const bundles = new StaticBundles();
    bundles.sync(new Map([["a", [mesh()]]]), recorder);
    bundles.record(recorder, [1]);
    bundles.recordVariant(TWO_SIDED_VARIANT, recorder, [1]);
    recorded.length = 0;
    bundles.recordVariant(TWO_SIDED_VARIANT, recorder, [1]);
    expect(recorded).toHaveLength(0);
    bundles.recordVariant(TWO_SIDED_VARIANT, recorder, [2]);
    expect(recorded).toHaveLength(1);
    recorded.length = 0;
    // A material change re-records the main bundle, and the variant follows.
    retoken();
    bundles.sync(new Map([["a", bundles["groups"].get("a")!.meshes]]), recorder);
    bundles.record(recorder, [2]);
    recorded.length = 0;
    bundles.recordVariant(TWO_SIDED_VARIANT, recorder, [2]);
    expect(recorded).toHaveLength(1);
  });

  it("keep re-recording a variant while its pipelines compile", () => {
    const { recorder, recorded, mesh } = setup();
    let pending = true;
    recorder.recordDraw = () => (pending ? "pending" : "drawn");
    const bundles = new StaticBundles();
    bundles.sync(new Map([["a", [mesh()]]]), recorder);
    bundles.record(recorder, [1]);
    bundles.recordVariant(UNDERSIDE_FILL_VARIANT, recorder, [1]);
    expect(bundles.visibleVariant(UNDERSIDE_FILL_VARIANT, everything)).toHaveLength(0);
    pending = false;
    recorded.length = 0;
    bundles.recordVariant(UNDERSIDE_FILL_VARIANT, recorder, [1]);
    expect(recorded).toHaveLength(1);
    expect(bundles.visibleVariant(UNDERSIDE_FILL_VARIANT, everything)).toHaveLength(1);
  });
});

describe("underside fill", () => {
  const solid = () => new Mesh(new Geometry().setAttribute("position", new Float32Array(9), 3), new Material());

  it("fills behind solid one-sided triangles only", () => {
    expect(fillsUndersides(solid())).toBe(true);
    const cases: ((m: Mesh) => void)[] = [
      (m) => { m.material.side = "double"; },
      (m) => { m.material.side = "back"; },
      (m) => { m.material.transparent = true; },
      (m) => { m.material.alphaTest = 0.5; },
      (m) => { m.material.colorWrite = false; },
      (m) => { m.material.depthWrite = false; },
      (m) => { m.material.defines.USE_WATER = true; },
      (m) => { m.topology = "line-list"; },
    ];
    for (const change of cases) {
      const m = solid();
      change(m);
      expect(fillsUndersides(m)).toBe(false);
    }
  });

  it("shades the gaps in dimmed ambient light under the linear fog, never the volume", () => {
    const source = createShaderComposer().compose(shaderSources.reflectionFill, {});
    expect(source).toContain("let rgb = frame.ambientColor.rgb * FILL_AMBIENT;");
    expect(source).toContain("mix(rgb, frame.fogColor.rgb, fog_factor(frame, distance))");
    expect(source).not.toContain("fogVolume");
  });
});

describe("Reflection Undersides option", () => {
  const ini = (value: unknown) => ({ getProperty: (key: string) => (key === INI_REFLECTION_UNDERSIDES ? value : undefined) });

  it("is off in the original look and maps its values to the reflection modes", () => {
    const option = findEnhancedGraphicsOption(INI_REFLECTION_UNDERSIDES)!;
    expect(option.values).toEqual(["Off", "Two-Sided", "Shadow"]);
    expect(option.defaultValue).toBe(0);
    expect(REFLECTION_UNDERSIDE_MODES[enhancedGraphicsValue(ini(undefined), INI_REFLECTION_UNDERSIDES)]).toBe("off");
    expect(REFLECTION_UNDERSIDE_MODES[enhancedGraphicsValue(ini(1), INI_REFLECTION_UNDERSIDES)]).toBe("two-sided");
    expect(REFLECTION_UNDERSIDE_MODES[enhancedGraphicsValue(ini(2), INI_REFLECTION_UNDERSIDES)]).toBe("fill");
  });

  it("uses Shadow in the presets that turn every reflection on", () => {
    const byName = (name: string) => ENHANCED_GRAPHICS_PRESETS.find((p) => p.name === name)!.values[INI_REFLECTION_UNDERSIDES];
    expect(byName("Original")).toBe(0);
    expect(byName("High")).toBe(2);
    expect(byName("Ultra")).toBe(2);
  });
});
