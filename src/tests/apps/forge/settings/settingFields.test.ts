import { expect, test } from "@jest/globals";
import { numberWhenDone, numberWhileTyping } from "@apps/forge/settings/SettingFields";

test("a font size typed one digit at a time isn't raised to the smallest on the way", () => {
  expect(numberWhileTyping("1", 8, 40)).toBeNull();
  expect(numberWhileTyping("16", 8, 40)).toBe(16);
  expect(numberWhileTyping("", 8, 40)).toBeNull();
  expect(numberWhileTyping("-", -200, 200)).toBeNull();
});

test("leaving the box saves the nearest allowed number, and nothing for none", () => {
  expect(numberWhenDone("1", 8, 40)).toBe(8);
  expect(numberWhenDone("400", 8, 40)).toBe(40);
  expect(numberWhenDone("", 8, 40)).toBeNull();
});
