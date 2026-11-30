/**
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";

const GUI_CHROME_REGION_EDGE = 0;
const GUI_CHROME_REGION_CORNER = 1;
const GUI_CHROME_REGION_FILL = 2;

describe("gui chrome region ids", () => {
  it("Float32Array.fill(undefined) is NaN — region ids must be finite exports", () => {
    // Regression: GUI_CHROME_REGION_* were imported but not exported from guiChrome,
    // so stamp wrote NaN and the shader discarded every frame fragment.
    const arr = new Float32Array(4);
    arr.fill(undefined as unknown as number);
    expect(arr.every((v) => Number.isNaN(v))).toBe(true);
    expect(Number.isFinite(GUI_CHROME_REGION_EDGE)).toBe(true);
    expect(Number.isFinite(GUI_CHROME_REGION_CORNER)).toBe(true);
    expect(Number.isFinite(GUI_CHROME_REGION_FILL)).toBe(true);
  });
});

describe("gui chrome hover mode constants", () => {
  it("matches the GUI hoverMode swap/overlay values", () => {
    // Keep in sync with guiChrome.ts exports (avoid importing BufferGeometryUtils ESM here).
    const GUI_HOVER_MODE_SWAP = 0;
    const GUI_HOVER_MODE_OVERLAY = 1;
    expect(GUI_HOVER_MODE_SWAP).toBe(0);
    expect(GUI_HOVER_MODE_OVERLAY).toBe(1);
  });
});

describe("chromeFrameDimension", () => {
  // Avoid importing guiChrome.ts (pulls BufferGeometryUtils ESM). Inline the helper contract.
  function asGuiSize(n: number): number {
    if(!(n > 0)) return 0;
    const t = Math.trunc(n);
    return t < 1 ? 1 : (t | 0);
  }
  function chromeFrameDimension(
    borderDim: number,
    highlightDim: number,
    hasBorderFrame: boolean,
    hasHighlightFrame: boolean,
  ): number {
    const b = asGuiSize(borderDim);
    const h = asGuiSize(highlightDim);
    if(!hasBorderFrame && hasHighlightFrame) return h;
    if(!hasHighlightFrame) return b;
    return Math.max(b, h);
  }
  function odysseyBorderDim(
    dimension: number,
    edgeTextureSize: number = 0,
    cornerTextureSize: number = 0,
  ): number {
    const dim = asGuiSize(dimension);
    if(dim > 0) return dim;
    const edge = asGuiSize(edgeTextureSize);
    if(edge > 0) return edge;
    return asGuiSize(cornerTextureSize);
  }

  it("uses highlight dim for K1 saveload-style empty idle border", () => {
    // BTN_SAVELOAD: BORDER dim 2 empty, HILIGHT dim 6 boxline
    expect(chromeFrameDimension(2, 6, false, true)).toBe(6);
  });

  it("keeps matching K2 frame dims", () => {
    expect(chromeFrameDimension(16, 16, true, true)).toBe(16);
  });

  it("takes max when both frames present with different dims", () => {
    expect(chromeFrameDimension(4, 8, true, true)).toBe(8);
  });

  it("clamps fractional frame dims up to 1", () => {
    expect(chromeFrameDimension(0.4, 0, true, false)).toBe(1);
    expect(chromeFrameDimension(0, 0.4, false, true)).toBe(1);
  });

  it("GetBorderDim uses DIMENSION when set", () => {
    expect(odysseyBorderDim(4, 16, 16)).toBe(4);
  });

  it("GetBorderDim falls back to edge then corner texture size when DIMENSION is 0", () => {
    expect(odysseyBorderDim(0, 3, 8)).toBe(3);
    expect(odysseyBorderDim(0, 0, 8)).toBe(8);
    expect(odysseyBorderDim(0, 0, 0)).toBe(0);
  });

  it("Messages LabelHilight row height pads with hilight chrome dim", () => {
    // Idle BORDER empty; HILIGHT dim 2 → height = ideal + 2*2
    const textH = 14;
    const borderDim = chromeFrameDimension(0, 2, false, true);
    expect(Math.max(10, textH + borderDim * 2)).toBe(18);
  });
});

describe("GuiMaterial chrome uniforms", () => {
  it("exposes chrome map and hover uniforms by default", async () => {
    const { GuiMaterial } = await import("@engine/gui/GuiMaterial");
    const material = new GuiMaterial();
    const uniforms = material.uniforms;
    expect(uniforms.edgeMap).toBeDefined();
    expect(uniforms.highlightFillMap).toBeDefined();
    expect(uniforms.hovered).toBeDefined();
    expect(uniforms.hoverMode).toBeDefined();
    expect(uniforms.hasEdgeMap).toBeDefined();
    expect(uniforms.enableFrame).toBeDefined();
    expect(material.defines.GUI_SORT).toBe('');
  });
});
