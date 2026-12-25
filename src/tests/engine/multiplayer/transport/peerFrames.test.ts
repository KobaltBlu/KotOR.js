import { describe, expect, it } from "@jest/globals";
import { FRAME_BYTES, joinFrames, splitFrames } from "@engine/multiplayer/transport/peerFrames";
import { ProtocolError } from "@engine/multiplayer/wire/ProtocolError";

const message = (length: number) => Uint8Array.from({ length }, (_, i) => i % 251);

describe('peer frames', () => {
  it.each([0, 1, FRAME_BYTES - 1, FRAME_BYTES, 100_000])('put a message of %i bytes back together', (length) => {
    const join = joinFrames();
    const frames = splitFrames(message(length));
    expect(Math.max(...frames.map((f) => f.length))).toBeLessThanOrEqual(FRAME_BYTES);
    const whole = frames.map((f) => join(f));
    expect(whole.slice(0, -1).every((w) => w === undefined)).toBe(true);
    expect(whole.at(-1)).toEqual(message(length));
  });

  it('keep messages apart', () => {
    const join = joinFrames();
    const seen = [message(40_000), message(3)].flatMap(splitFrames).map((f) => join(f)).filter((w) => !!w);
    expect(seen.map((w) => w?.length)).toEqual([40_000, 3]);
  });

  it('reject what no player sends', () => {
    expect(() => joinFrames()(new Uint8Array(0))).toThrow(ProtocolError);
    expect(() => joinFrames()(Uint8Array.of(9, 1))).toThrow(ProtocolError);
  });
});
