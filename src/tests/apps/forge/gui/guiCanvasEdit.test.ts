import { describe, expect, jest, test } from "@jest/globals";

jest.mock("@apps/forge/KotOR", () => ({}));

import { GUI_HANDLE_SIZE, guiHandleAt, guiHandles, resizeGuiExtent } from "@apps/forge/gui/guiCanvasEdit";

const extent = { left: 100, top: 50, width: 80, height: 20 };

describe("resizing a control", () => {
  test("the dragged edge moves and the others stay", () => {
    expect(resizeGuiExtent(extent, "se", 10, 5)).toEqual({ left: 100, top: 50, width: 90, height: 25 });
    expect(resizeGuiExtent(extent, "nw", 10, 5)).toEqual({ left: 110, top: 55, width: 70, height: 15 });
    expect(resizeGuiExtent(extent, "n", 10, -5)).toEqual({ left: 100, top: 45, width: 80, height: 25 });
  });
  test("an edge stops at the one across from it", () => {
    expect(resizeGuiExtent(extent, "w", 500, 0)).toEqual({ left: 179, top: 50, width: 1, height: 20 });
    expect(resizeGuiExtent(extent, "s", 0, -500)).toEqual({ left: 100, top: 50, width: 80, height: 1 });
  });
});

describe("resize handles", () => {
  const box = { min: { x: 0, y: 0 }, max: { x: 100, y: 12 } };
  test("are outside the control, so a small one can still be dragged", () => {
    expect(guiHandles(box).map(({ edge }) => edge)).toEqual(["nw", "ne", "sw", "se", "n", "s"]);
    expect(guiHandleAt(box, { x: 4, y: 6 })).toBeUndefined();
    expect(guiHandleAt(box, { x: 100 + GUI_HANDLE_SIZE / 2, y: 12 + GUI_HANDLE_SIZE / 2 })).toBe("ne");
    expect(guiHandleAt(box, { x: 50, y: -3 })).toBe("s");
  });
});
