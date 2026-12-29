import { describe, expect, test } from "@jest/globals";
import { bytesToText, findBytes, parseSearchBytes } from "@apps/forge/components/tabs/tab-hex-editor/hexEditorFormat";

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

test("bytes are copied as hex or as the text shown", () => {
  const bytes = Uint8Array.from([0x4d, 0x44, 0x4c, 0, 0xff]);
  expect(bytesToText(bytes, "hex")).toBe("4D 44 4C 00 FF");
  expect(bytesToText(bytes, "hex", false)).toBe("4d 44 4c 00 ff");
  expect(bytesToText(bytes, "text")).toBe("MDL..");
  expect([...parseSearchBytes(bytesToText(bytes, "hex"), "hex")!]).toEqual([...bytes]);
});

describe("finding bytes", () => {
  const bytes = ascii("Door door DOOR");
  test("onward and back, round the ends", () => {
    const door = ascii("door");
    expect(findBytes(bytes, door, 0)).toBe(5);
    expect(findBytes(bytes, door, 6)).toBe(5);
    expect(findBytes(bytes, door, 0, { anyCase: true })).toBe(0);
    expect(findBytes(bytes, door, 1, { anyCase: true })).toBe(5);
    expect(findBytes(bytes, door, 11, { anyCase: true })).toBe(0);
    expect(findBytes(bytes, door, 9, { back: true, anyCase: true })).toBe(5);
    expect(findBytes(bytes, door, -1, { back: true, anyCase: true })).toBe(10);
  });

  test("nothing to find", () => {
    expect(findBytes(bytes, ascii("window"), 0)).toBe(-1);
    expect(findBytes(ascii("ab"), ascii("abc"), 0)).toBe(-1);
    expect(findBytes(bytes, new Uint8Array(0), 0)).toBe(-1);
  });

  test("hex can be written several ways, half a byte can't", () => {
    for (const input of ["4d444C", "4D 44 4C", "0x4D, 0x44, 0x4C"]) expect([...parseSearchBytes(input, "hex")!]).toEqual([0x4d, 0x44, 0x4c]);
    for (const input of ["4D4", "xy", ""]) expect(parseSearchBytes(input, "hex")).toBeNull();
    expect(parseSearchBytes("\u4e00", "text")).toBeNull();
  });
});
