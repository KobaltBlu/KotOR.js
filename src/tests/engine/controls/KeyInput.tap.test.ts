/**
 * @jest-environment node
 *
 * A key pressed and released between two frames still reads as pressed for
 * the next frame (Keyboard.onFrameEnd clears it).
 */
import { describe, expect, it } from "@jest/globals";
import { KeyInput } from "@engine/controls/KeyInput";

describe("KeyInput tap between frames", () => {
  it("keeps the press until the frame ends", () => {
    const key = new KeyInput("Enter");
    key.keyDown();
    key.keyUp();
    expect(key.down).toBe(false);
    expect(key.pressed).toBe(true);
  });
});
