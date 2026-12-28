import { expect, test } from "@jest/globals";
import { nextMenuIndex } from "@apps/forge/components/common/menuFocus";

test("the arrows go round an open menu, Home and End to its ends", () => {
  expect(nextMenuIndex("ArrowDown", -1, 3)).toBe(0);
  expect(nextMenuIndex("ArrowDown", 2, 3)).toBe(0);
  expect(nextMenuIndex("ArrowUp", 0, 3)).toBe(2);
  expect(nextMenuIndex("ArrowUp", -1, 3)).toBe(2);
  expect(nextMenuIndex("ArrowUp", 2, 3)).toBe(1);
  expect(nextMenuIndex("Home", 2, 3)).toBe(0);
  expect(nextMenuIndex("End", 0, 3)).toBe(2);
});

test("other keys, and a menu with nothing to pick, are left alone", () => {
  expect(nextMenuIndex("w", 0, 3)).toBeUndefined();
  expect(nextMenuIndex("ArrowDown", -1, 0)).toBeUndefined();
});
