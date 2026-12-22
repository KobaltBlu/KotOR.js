/**
 * @jest-environment node
 *
 * The Endar Spire bridge (end_m01aa) has a star dome centred on the cockpit
 * with the Sith fleet and Taris inside it. Sorted by its centre the dome is
 * the nearest transparent and drew over everything it encloses, hiding the
 * planet and, at some camera angles, the windows. A mesh around the camera
 * sorts by its far side so it draws first.
 */
import { describe, expect, it } from "@jest/globals";
import { boundsSortDepth, compareTransparent } from "@gpu/render/RenderList";

const item = (depth: number, materialId: number) => ({ renderOrder: 0, pipelineId: 0, materialId, depth });

describe("boundsSortDepth", () => {
  it("keeps the centre distance for a mesh in front of the camera", () => {
    expect(boundsSortDepth(185, 130)).toBe(185);
  });

  it("sorts a mesh around the camera by its far side", () => {
    expect(boundsSortDepth(2, 212)).toBe(214);
  });

  it("draws the star dome before the ships and window inside it", () => {
    const dome = item(boundsSortDepth(2, 212), 1);
    const ship = item(boundsSortDepth(185, 130), 2);
    const window = item(boundsSortDepth(6, 4), 3);
    const sorted = [window, ship, dome].sort(compareTransparent);
    expect(sorted.map((i) => i.materialId)).toEqual([1, 2, 3]);
  });
});
