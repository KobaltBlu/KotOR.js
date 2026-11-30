/**
 * @jest-environment node
 *
 * TSL menus grow to the viewport height; a viewport narrower than 4:3 fits
 * the width instead so the 800x600 panel is never cut off.
 */
import { describe, expect, it } from "@jest/globals";
import { getMenuViewportScale } from "@engine/gui/menuViewportScale";

describe("getMenuViewportScale", () => {
  it("fills the height on a wide viewport", () => {
    expect(getMenuViewportScale(1920, 1080)).toBeCloseTo(1.8, 10);
    expect(getMenuViewportScale(1920, 897)).toBeCloseTo(897 / 600, 10);
  });

  it("is 1 at the design size", () => {
    expect(getMenuViewportScale(800, 600)).toBe(1);
  });

  it("fits the width on a viewport narrower than 4:3", () => {
    expect(getMenuViewportScale(800, 1200)).toBe(1);
    expect(getMenuViewportScale(400, 600)).toBe(0.5);
  });

  it("falls back to 1 before the viewport has a size", () => {
    expect(getMenuViewportScale(0, 0)).toBe(1);
    expect(getMenuViewportScale(NaN, 600)).toBe(1);
  });
});
