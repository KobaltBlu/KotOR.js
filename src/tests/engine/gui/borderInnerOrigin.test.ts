/**
 * @jest-environment node
 *
 * List rows sit in the border's inner extent, so the row hit test has to start
 * from the same corner the rows are drawn from.
 */
import { describe, expect, it } from "@jest/globals";
import { borderInnerExtent, borderInnerOrigin } from "@engine/gui/borderInnerExtent";

describe("border inner extent origin", () => {
  it("starts at DIMENSION less INNEROFFSET / INNEROFFSETY (TSL computer_p replies)", () => {
    const args = { width: 590, height: 168, dimension: 32, innerOffset: 6, innerOffsetY: 20 };
    expect(borderInnerExtent(args)).toEqual({ width: 538, height: 144 });
    expect(borderInnerOrigin(args)).toEqual({ left: 26, top: 12 });
  });

  it("caps the X offset at DIMENSION and falls back to INNEROFFSET for Y", () => {
    expect(borderInnerOrigin({ width: 100, height: 100, dimension: 8, innerOffset: 12, innerOffsetY: 0 }))
      .toEqual({ left: 0, top: -4 });
  });

  it("collapses a side too small for the frame to its centre", () => {
    expect(borderInnerOrigin({ width: 38, height: 40, dimension: 16, innerOffset: 0 }))
      .toEqual({ left: 19, top: 16 });
  });
});
