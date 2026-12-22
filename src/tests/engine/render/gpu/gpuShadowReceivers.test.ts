/**
 * @jest-environment node
 *
 * An Intel Iris Xe (D3D12) hung the GPU the first time shadow-receiving
 * surfaces drew, with shadows on and also with them off (no shadow maps).
 * With shadows off the renderer now compiles surfaces without USE_SHADOWS,
 * and the shadow sampling is written without `continue` and with a fixed
 * light loop bound.
 */
import { describe, expect, it } from "@jest/globals";
import { createShaderComposer, drawDefines } from "@gpu";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

const defines = { USE_NORMAL: true, USE_UV: true, USE_MAP: true, MAP_BINDING: 0, USE_LIGHTING: true, USE_SHADOWS: true };

describe("shadow receivers", () => {
  it("drop USE_SHADOWS while shadows are off and keep it while on", () => {
    expect(drawDefines(defines, false)).not.toHaveProperty("USE_SHADOWS");
    expect(drawDefines(defines, true).USE_SHADOWS).toBe(true);
    // The material's own defines are left alone.
    expect(defines.USE_SHADOWS).toBe(true);
  });

  it("compile no shadow sampling without USE_SHADOWS", () => {
    const source = createShaderComposer().compose(odysseyStaticSource, drawDefines(defines, false));
    expect(source).not.toContain("shadow_factor");
    expect(source).not.toContain("textureSampleCompareLevel");
  });

  it("sample shadows with a fixed light loop and no continue", () => {
    // Line endings follow the checkout (CRLF on Windows with autocrlf).
    const source = createShaderComposer().compose(odysseyStaticSource, drawDefines(defines, true)).replace(/\r\n/g, "\n");
    const start = source.indexOf("fn shadow_factor(");
    const end = source.indexOf("\n}\n", source.indexOf("fn shadow_light_factor(")) + 3;
    const shadows = source.slice(start, end);
    expect(start).toBeGreaterThan(-1);
    expect(shadows).toContain("for (var i = 0u; i < 4u; i++)");
    expect(shadows).toContain("if (i >= count) { break; }");
    expect(shadows).not.toMatch(/\bcontinue\b/);
    expect(source).toContain("rgb = rgb * shadow_factor(");
  });
});
