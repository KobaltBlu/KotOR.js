import { describe, expect, test } from "@jest/globals";
import { decodeGameText, encodeGameText, textEncodingOf } from "@apps/forge/helpers/gameText";

describe("game text", () => {
  test("every Windows-1252 byte comes back as it was", () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(encodeGameText(decodeGameText(bytes))).toEqual(bytes);
  });

  test("a UTF-8 file is read and written as UTF-8", () => {
    const bytes = new TextEncoder().encode("// café ’");
    expect(textEncodingOf(bytes)).toBe("utf-8");
    expect(decodeGameText(bytes)).toBe("// café ’");
    expect(encodeGameText("// café ’", "utf-8")).toEqual(bytes);
  });

  test("text the game's encoding can't hold is not lost", () => {
    expect(decodeGameText(encodeGameText("Ж é"))).toBe("Ж é");
  });

  test("a missing or empty file is empty text", () => {
    expect(decodeGameText(undefined)).toBe("");
    expect(decodeGameText(new Uint8Array(0))).toBe("");
  });
});
