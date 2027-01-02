/**
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import {
  scrollBarDragValue,
  scrollBarRegion,
  scrollBarThumbCenterY,
  scrollBarThumbSize,
} from "@engine/gui/scrollBarThumb";

describe("scrollBarThumbSize (engine SetExtent)", () => {
  it("uses border inner width, not full track width", () => {
    const size = scrollBarThumbSize({
      trackWidth: 20,
      trackHeight: 200,
      borderDimension: 3,
      maxValue: 10,
      visibleItemCount: 5,
    });
    // inner width = 20 - 2*3 = 14
    expect(size.width).toBe(14);
    expect(size.width).toBeLessThan(20);
  });

  it("clamps thumb height to minimum 4 when maxValue > 1", () => {
    const size = scrollBarThumbSize({
      trackWidth: 16,
      trackHeight: 100,
      borderDimension: 0,
      maxValue: 100,
      visibleItemCount: 1,
    });
    // 1/(1+100)*100 ≈ 0.99 → floors to 0 → clamp 4
    expect(size.height).toBe(4);
  });

  it("has no width in a bar without any", () => {
    const size = scrollBarThumbSize({
      trackWidth: 0,
      trackHeight: 400,
      borderDimension: 0,
      maxValue: 1,
      visibleItemCount: 1,
    });
    expect(size.width).toBe(0);
  });

  it("fills the track when maxValue <= 1", () => {
    const size = scrollBarThumbSize({
      trackWidth: 16,
      trackHeight: 120,
      borderDimension: 0,
      maxValue: 1,
      visibleItemCount: 5,
    });
    expect(size.height).toBe(120);
    expect(size.travel).toBe(0);
  });
});

describe("scrollBarDragValue (engine HandleMouseCapturedMovement)", () => {
  it("zero delta keeps start value (no jump past cursor)", () => {
    expect(scrollBarDragValue({
      deltaY: 0,
      travel: 100,
      startValue: 3,
      maxIndex: 9,
      oneBased: false,
    })).toBe(3);
  });

  it("uses current - start panel Y (positive delta scrolls down)", () => {
    // Half of travel → half of maxIndex from start 0
    expect(scrollBarDragValue({
      deltaY: 50,
      travel: 100,
      startValue: 0,
      maxIndex: 10,
      oneBased: false,
    })).toBe(5);
  });

  it("one-based oversized scroll clamps to [1, pages]", () => {
    expect(scrollBarDragValue({
      deltaY: -1000,
      travel: 80,
      startValue: 2,
      maxIndex: 4,
      oneBased: true,
    })).toBe(1);
    expect(scrollBarDragValue({
      deltaY: 1000,
      travel: 80,
      startValue: 2,
      maxIndex: 4,
      oneBased: true,
    })).toBe(5);
  });
});

describe("scrollBarThumbCenterY", () => {
  it("places t=0 at positive Y (visual top)", () => {
    expect(scrollBarThumbCenterY(100, 0)).toBe(50);
    expect(scrollBarThumbCenterY(100, 1)).toBe(-50);
  });
});

describe("scrollBarRegion", () => {
  // A 200-tall list: 16px arrows plus a 4px border gap each side leave a
  // 160px track (top at 20); a 40px thumb at the top of its 120px travel.
  const layout = {
    barWidth: 16, barHeight: 200, trackHeight: 160,
    thumbWidth: 12, thumbHeight: 40, thumbCenterY: scrollBarThumbCenterY(120, 0), hasThumb: true,
  };

  it("hits the thumb where it is drawn, past the border gap", () => {
    // Drawn thumb spans y 20..60 (track top 20, centre +60 from the track centre).
    expect(scrollBarRegion(layout, 8, 21)).toBe("thumb");
    expect(scrollBarRegion(layout, 8, 58)).toBe("thumb");
    expect(scrollBarRegion(layout, 8, 64)).toBe("after");
  });

  it("follows the thumb along its travel", () => {
    const bottom = { ...layout, thumbCenterY: scrollBarThumbCenterY(120, 1) };
    expect(scrollBarRegion(bottom, 8, 150)).toBe("thumb");
    expect(scrollBarRegion(bottom, 8, 100)).toBe("before");
  });

  it("gives the space above and below the track to the arrows", () => {
    expect(scrollBarRegion(layout, 8, 2)).toBe("up");
    expect(scrollBarRegion(layout, 8, 18)).toBe("up");
    expect(scrollBarRegion(layout, 8, 185)).toBe("down");
    expect(scrollBarRegion(layout, 8, 210)).toBe("miss");
  });
});
