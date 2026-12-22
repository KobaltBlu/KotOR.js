/**
 * @jest-environment node
 *
 * A list box whose rows differ in height ends its page at the last row that
 * fits, so rows past the viewport are reached with the scrollbar instead of
 * being counted as visible and clipped away. The computer console's replies
 * (three two-line rows and three one-line rows in a 144px box) hid "Log out"
 * this way.
 */
import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { unequalBottomVisibleIndex } from "@engine/gui/listBoxUnequalLayout";

function stack(heights: number[], top = 0): number[] {
  const tops: number[] = [];
  let y = top;
  for (const h of heights) {
    tops.push(y);
    y += h;
  }
  return tops;
}

describe("unequal-height list box page", () => {
  it("ends the page before the first row that runs past the viewport", () => {
    const heights = [38, 38, 38, 19, 19, 19];
    // 38 * 3 + 19 = 133 fits in 144; the fifth row ends at 152.
    expect(unequalBottomVisibleIndex(stack(heights), heights, 0, 144)).toBe(3);
  });

  it("shows every row when they all fit", () => {
    const heights = [38, 19, 19, 19];
    expect(unequalBottomVisibleIndex(stack(heights), heights, 0, 144)).toBe(3);
  });

  it("counts from a scrolled top row", () => {
    const heights = [38, 38, 38, 19, 19, 19];
    // Scrolled to row 2: rows above sit at negative tops.
    const tops = stack(heights, -76);
    expect(unequalBottomVisibleIndex(tops, heights, 2, 144)).toBe(5);
  });

  it("keeps the top row on the page even when it alone overflows", () => {
    const heights = [200, 19];
    expect(unequalBottomVisibleIndex(stack(heights), heights, 0, 144)).toBe(0);
  });

  it("is what the list box lays out with, on a fresh layout too", () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, "../../../engine/gui/GUIListBox.ts"),
      "utf8",
    );
    expect(source).toContain(
      "this.bottomVisibleIndex = unequalBottomVisibleIndex(tops, heights, this.topVisibleIndex, vh);",
    );
    expect(source).not.toMatch(/bottomVisibleIndex === -1 \|\| filled/);
  });
});
