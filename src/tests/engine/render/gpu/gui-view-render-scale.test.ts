/**
 * @jest-environment node
 *
 * TSL menus scale their panel to the viewport (1.495 at 1920x897), and the
 * main menu's 3D view was rendered at its unscaled control size, then
 * stretched over the larger area on screen, so it looked blurry. GUI 3D views
 * now render at the pixels their quad covers.
 */
import { describe, expect, it } from "@jest/globals";
import { batchPixelSize, guiViewRenderScale } from "@engine/render/gpu/GpuGuiTargets";
import { GUI_VERTEX_FLOATS } from "@engine/render/gpu/GpuGuiDrawList";

/** Two triangles over the clip rectangle (x0, y0)-(x1, y1). */
function quad(x0: number, y0: number, x1: number, y1: number): Float32Array {
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y0], [x1, y1], [x0, y1]];
  const out = new Float32Array(corners.length * GUI_VERTEX_FLOATS);
  corners.forEach(([x, y], i) => { out[i * GUI_VERTEX_FLOATS] = x; out[i * GUI_VERTEX_FLOATS + 1] = y; });
  return out;
}

describe("batchPixelSize", () => {
  it("measures a quad in target pixels", () => {
    expect(batchPixelSize(quad(-0.5, -0.25, 0.5, 0.25), { first: 0, count: 6 }, 1920, 897))
      .toEqual({ width: 960, height: 224.25 });
  });

  it("is empty for a degenerate batch", () => {
    expect(batchPixelSize(quad(0, 0, 0, 0), { first: 0, count: 6 }, 1920, 897)).toEqual({ width: 0, height: 0 });
  });
});

describe("guiViewRenderScale", () => {
  it("renders at the control size when shown at it", () => {
    expect(guiViewRenderScale(400, 300, 400, 300, 8192)).toBe(1);
  });

  it("never renders below the control size", () => {
    expect(guiViewRenderScale(200, 150, 400, 300, 8192)).toBe(1);
  });

  it("covers a TSL menu scaled to 1.495", () => {
    expect(guiViewRenderScale(400 * 1.495, 300 * 1.495, 400, 300, 8192)).toBe(1.5);
  });

  it("adds the device pixel ratio", () => {
    expect(guiViewRenderScale(400 * 1.495 * 2, 300 * 1.495 * 2, 400, 300, 8192)).toBe(3);
  });

  it("keeps an exact step", () => {
    expect(guiViewRenderScale(800, 600, 400, 300, 8192)).toBe(2);
  });

  it("stays within the device's texture size", () => {
    expect(guiViewRenderScale(4000, 3000, 1000, 750, 2048)).toBe(2);
    expect(guiViewRenderScale(4000, 3000, 4000, 3000, 2048)).toBe(1);
  });

  it("caps supersampling", () => {
    expect(guiViewRenderScale(4000, 3000, 100, 75, 8192)).toBe(4);
  });
});
