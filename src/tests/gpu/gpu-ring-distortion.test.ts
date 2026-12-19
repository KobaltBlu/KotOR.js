/**
 * @jest-environment node
 *
 * The screen distortion map (distortiontex) is the game's procedural ring
 * texture, redrawn every frame: the heat shimmer behind the swoop bike and
 * Force distortion ripple through it.
 */
import { describe, expect, it } from "@jest/globals";
import { RING_DISTORTION_SIZE, RingDistortionTexture, advanceRingPhase, ringDistortionTexels } from "@engine/render/gpu/GpuDistortionTexture";

const texel = (data: Uint8Array, x: number, y: number) => Array.from(data.slice((y * RING_DISTORTION_SIZE + x) * 4, (y * RING_DISTORTION_SIZE + x) * 4 + 4));

describe("ring distortion texture", () => {
  it("draws the same offset in red and green, full blue and alpha, within 0.03 of grey", () => {
    const data = ringDistortionTexels(0);
    expect(data.length).toBe(RING_DISTORTION_SIZE * RING_DISTORTION_SIZE * 4);
    for (let i = 0; i < data.length; i += 4) {
      expect(data[i]).toBe(data[i + 1]);
      expect(data[i + 2]).toBe(255);
      expect(data[i + 3]).toBe(255);
      expect(Math.abs(data[i] - 127.5)).toBeLessThanOrEqual(0.03 * 255 + 1);
    }
  });

  it("is rings: texels the same distance from the centre match", () => {
    const data = ringDistortionTexels(1.3);
    // Texel (x, y) sits at ((x + 1) / 32 - 0.5, (y + 1) / 32 - 0.5), so 15 is the centre.
    expect(texel(data, 15 + 4, 15)).toEqual(texel(data, 15, 15 + 4));
    expect(texel(data, 15 - 4, 15)).toEqual(texel(data, 15, 15 - 4));
    // At the centre, cos(25 * phase).
    expect(texel(data, 15, 15)[0]).toBe(Math.trunc((Math.cos(25 * 1.3) * 0.03 + 0.5) * 255));
  });

  it("moves as the phase advances, a radian a second, kept within one turn", () => {
    const before = ringDistortionTexels(0);
    const after = ringDistortionTexels(advanceRingPhase(0, 1 / 30));
    expect(Array.from(after)).not.toEqual(Array.from(before));
    expect(advanceRingPhase(0, 0.5)).toBeCloseTo(0.5, 6);
    expect(advanceRingPhase(6.2, 0.2)).toBeCloseTo(6.4 - Math.PI * 2, 5);
  });

  it("holds still on a paused frame: no time passing, no redraw", () => {
    const writes: Uint8Array[] = [];
    const device = {
      createTexture: () => ({}),
      queue: { writeTexture: (_dst: unknown, data: Uint8Array) => { writes.push(Uint8Array.from(data)); } },
    } as unknown as GPUDevice;
    const ring = new RingDistortionTexture(device);
    ring.update(1 / 30); ring.flush();
    ring.update(1 / 30); ring.flush();
    const drawn = writes.length;
    ring.update(0); ring.flush();
    ring.update(0); ring.flush();
    expect(writes.length).toBe(drawn);
    ring.update(1 / 30); ring.flush();
    expect(Array.from(writes[writes.length - 1])).toEqual(Array.from(ringDistortionTexels(advanceRingPhase(advanceRingPhase(0, 1 / 30), 1 / 30))));
  });

  it("uploads only when flushed: frames without a distortion mask skip the redraw", () => {
    const writes: Uint8Array[] = [];
    const device = {
      createTexture: () => ({}),
      queue: { writeTexture: (_dst: unknown, data: Uint8Array) => { writes.push(Uint8Array.from(data)); } },
    } as unknown as GPUDevice;
    const ring = new RingDistortionTexture(device);
    const initial = writes.length;
    for (let i = 0; i < 5; i++) ring.update(1 / 30);
    expect(writes.length).toBe(initial);
    ring.flush();
    ring.flush();
    expect(writes.length).toBe(initial + 1);
    // The flush draws the phase the last update queued, as drawing every frame would have.
    let phase = 0;
    for (let i = 0; i < 4; i++) phase = advanceRingPhase(phase, 1 / 30);
    expect(Array.from(writes[writes.length - 1])).toEqual(Array.from(ringDistortionTexels(phase)));
  });
});
