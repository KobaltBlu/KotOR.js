import { describe, expect, test } from "@jest/globals";
import { CARD, CENTER_CARD, fitPan, fitScale, placeGraph, zoomAt, type Point } from "@apps/forge/dlg/dlgGraphLayout";

const VIEW = { width: 1000, height: 850 };
const box = (at: Point, size = CARD) => ({ left: at.x, top: at.y, right: at.x + size.width, bottom: at.y + size.height });
const overlap = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe.each(["horizontal", "vertical"] as const)("the %s graph", (layout) => {
  test.each([[0, 0], [1, 1], [3, 10], [25, 50]])("with %i cards in and %i out, none cover each other", (inCount, outCount) => {
    const places = placeGraph(layout, inCount, outCount, VIEW);
    const cards = [
      ...places.inbound.map((at) => box(at)),
      ...places.outbound.map((at) => box(at)),
      box({ x: -CENTER_CARD.width / 2, y: -CENTER_CARD.height / 2 }, CENTER_CARD),
      box(places.add, { width: CENTER_CARD.width, height: 32 }),
    ];
    cards.forEach((card, i) => cards.slice(i + 1).forEach((other) => expect(overlap(card, other)).toBe(false)));
    for (const card of cards) {
      expect(card.left).toBeGreaterThanOrEqual(places.bounds.left);
      expect(card.right).toBeLessThanOrEqual(places.bounds.right);
      expect(card.top).toBeGreaterThanOrEqual(places.bounds.top);
      expect(card.bottom).toBeLessThanOrEqual(places.bounds.bottom);
    }
  });

  test("a line with 1 link in and 8 out is all in view", () => {
    const { bounds } = placeGraph(layout, 1, 8, VIEW);
    const scale = fitScale(bounds, VIEW);
    const pan = fitPan(bounds, VIEW, scale);
    expect(pan.x + bounds.left * scale).toBeGreaterThanOrEqual(-VIEW.width / 2);
    expect(pan.x + bounds.right * scale).toBeLessThanOrEqual(VIEW.width / 2);
    expect(pan.y + bounds.top * scale).toBeGreaterThanOrEqual(-VIEW.height / 2);
    expect(pan.y + bounds.bottom * scale).toBeLessThanOrEqual(VIEW.height / 2);
  });

  test("with more than fits, the selected line stays in view and readable", () => {
    const { bounds } = placeGraph(layout, 0, 50, { width: 500, height: 400 });
    const scale = fitScale(bounds, { width: 500, height: 400 });
    const pan = fitPan(bounds, { width: 500, height: 400 }, scale);
    expect(scale).toBe(0.65);
    expect(Math.abs(pan.x) + (CENTER_CARD.width / 2) * scale).toBeLessThanOrEqual(250);
    expect(Math.abs(pan.y) + (CENTER_CARD.height / 2) * scale).toBeLessThanOrEqual(200);
  });
});

test("zooming keeps what is under the pointer where it is, and stops at the ends", () => {
  const at = { x: 120, y: -40 };
  const before = { x: 30, y: 10 };
  const { pan, scale } = zoomAt(before, 1, 1.5, at);
  expect(scale).toBe(1.5);
  expect((at.x - pan.x) / scale).toBeCloseTo((at.x - before.x) / 1);
  expect((at.y - pan.y) / scale).toBeCloseTo((at.y - before.y) / 1);
  expect(zoomAt(before, 2, 2, at)).toEqual({ pan: before, scale: 2 });
});
