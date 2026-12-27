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
import { boundsSortDepth, compareTransparent, DrawLayer, sortTransparent, type DrawOrder } from "@gpu/render/RenderList";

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

describe("sortTransparent", () => {
  const draw = (name: string, depth: number, order: Partial<DrawOrder> | null = {}) => ({
    ...item(depth, 0), name, order: order && { layer: DrawLayer.SCENE, fade: 1, late: false, group: null as object | null, rank: 0, ...order },
  });
  const names = (...draws: ReturnType<typeof draw>[]) => sortTransparent(draws).map((d) => d.name);

  it("draws the scene, then all particles, then blades, whatever their distance", () => {
    expect(names(
      draw("blade", 50, { layer: DrawLayer.BLADES }),
      draw("smoke", 40, { layer: DrawLayer.PARTICLES }),
      draw("glass", 1, null),
      draw("hair", 5),
    )).toEqual(["hair", "glass", "smoke", "blade"]);
  });

  it("draws solid objects before fading ones, and effect models after the rest of either", () => {
    expect(names(
      draw("fading corpse", 30, { fade: 0.5 }),
      draw("effect", 20, { late: true }),
      draw("near", 2),
      draw("far", 9),
    )).toEqual(["far", "near", "effect", "fading corpse"]);
  });

  it("orders an object's own particles by rank, and others by distance with glowing ones last", () => {
    const fire = {}, steam = {};
    const particles = (name: string, depth: number, group: object, rank: number, late: boolean) =>
      draw(name, depth, { layer: DrawLayer.PARTICLES, group, rank, late });
    expect(names(
      particles("fire smoke", 10, fire, 2, false),
      particles("fire glow", 10, fire, 1, true),
      particles("near steam", 4, steam, 9, false),
    )).toEqual(["fire glow", "near steam", "fire smoke"]);
  });
});
