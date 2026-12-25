/**
 * @jest-environment node
 *
 * Textures that move by themselves: the water and arturo fields, how they
 * bend a picture, and the film noise.
 */
import { describe, expect, it } from "@jest/globals";
import { TXIPROCEDURETYPE } from "@core/enums/graphics/txi/TXIPROCEDURETYPE";
import { TXI } from "@core/resource/TXI";
import { ArturoField, distortPicture, isProceduralTexture, ProceduralTexture, smoothHeights, spreadHeights, WaterField } from "@engine/render/gpu/proceduralTextures";

/** Repeatable random numbers. */
function seeded(seed = 1): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

describe("TXI fields of moving textures", () => {
  it("reads the lists, sizes and speeds the games ship", () => {
    const txi = new TXI("proceduretype arturo\nchannelscale 4\n0.2\n0.3\n0.4\n30.2\nchanneltranslate 4\n0.5\n0.7\n0.6\n0.5\ndistort 2\narturowidth 32\narturoheight 16\ndistortionamplitude 4\nspeed 60");
    expect(txi.procedureType).toBe(TXIPROCEDURETYPE.ARTURO);
    expect(txi.channelScale).toEqual([0.2, 0.3, 0.4, 30.2]);
    expect(txi.channelTranslate).toEqual([0.5, 0.7, 0.6, 0.5]);
    expect([txi.distort, txi.arturoWidth, txi.arturoHeight, txi.distortionAmplitude, txi.speed]).toEqual([2, 32, 16, 4, 60]);
  });

  it("starts from the games' defaults and reads distort as a whole number", () => {
    const txi = new TXI("proceduretype water\ndistort 0.1");
    expect([txi.distort, txi.distortAngle, txi.distortionAmplitude, txi.speed]).toEqual([0, 1, 5, 1]);
    expect([txi.waterWidth, txi.waterHeight, txi.arturoWidth, txi.arturoHeight]).toEqual([31, 31, 15, 15]);
    expect(isProceduralTexture(txi)).toBe(true);
    expect(isProceduralTexture(new TXI("proceduretype cycle"))).toBe(false);
  });
});

describe("WaterField", () => {
  it("stays level until something pushes it, then ripples outward within its limits", () => {
    const water = new WaterField(16, 16, 57.29578, 2.864789, seeded());
    water.step(1 / 6);
    expect(new Set(water.heights)).toEqual(new Set([127]));
    for (let i = 0; i < 400; i++) water.step(1 / 6);
    expect(Math.min(...water.heights)).toBeGreaterThanOrEqual(40);
    expect(Math.max(...water.heights)).toBeLessThanOrEqual(215);
    expect(new Set(water.heights).size).toBeGreaterThan(50);
  });
});

describe("ArturoField", () => {
  it("shows the state it is leaving first, and moves on once its time is up", () => {
    const field = new ArturoField(16, 16, 6, seeded());
    const { previous, current } = field;
    // 6 speed: 0.15 a step, so the seventh step passes 1.
    for (let i = 0; i < 6; i++) field.step();
    expect(field.current).toBe(current);
    field.step();
    expect(field.previous).toBe(current);
    expect(field.previous).not.toBe(previous);
  });
});

describe("laying heights into a picture", () => {
  it("reads the picture from the direction each height points", () => {
    // 4x4, each texel's red its index.
    const base = new Uint8Array(64);
    for (let i = 0; i < 16; i++) base[i * 4] = i;
    const read = (h: number, turn = true): number => distortPicture(base, new Uint8Array(16).fill(h), 4, 4, 1.5, turn, new Uint8Array(64))[0];
    // Height 0 points along the rows: the next one, same column.
    expect(read(0)).toBe(4);
    // Half a turn points back: two rows up, round the edge.
    expect(read(128)).toBe(8);
    // Without turning, the highest water reads one texel along both ways.
    expect(read(255, false)).toBe(5);
  });

  it("scales and lifts each channel by its own amounts, truncating both", () => {
    const out = spreadHeights(Uint8Array.from([200]), [0.2, 0, 1], [0.5, 0.5], new Uint8Array(4));
    expect(Array.from(out)).toEqual([40 + 127, 127, 200, 200]);
  });

  it("smooths by whole eighths", () => {
    const from = new Uint8Array(16);
    from[5] = 200;
    const out = smoothHeights(from, 4, 4, new Uint8Array(16));
    expect([out[5], out[4], out[6], out[1], out[9], out[0]]).toEqual([100, 25, 25, 25, 25, 0]);
  });
});

describe("ProceduralTexture", () => {
  const base = new Uint8Array(32 * 32 * 4).map((_, i) => (i * 7) & 255);

  it("steps water thirty times a second and holds it while time stands still", () => {
    const moving = new ProceduralTexture(new TXI("proceduretype water\ndistort 1\nspeed 4"), base, 32, 32, false, seeded());
    let steps = 0;
    for (let i = 0; i < 120; i++) if (moving.update(1 / 60)) steps++;
    expect(steps).toBeGreaterThanOrEqual(60);
    expect(steps).toBeLessThanOrEqual(61);
    expect(moving.update(0)).toBe(false);
  });

  it("steps arturo about eleven times a second", () => {
    const moving = new ProceduralTexture(new TXI("proceduretype arturo\ndistort 1"), base, 32, 32, false, seeded());
    let steps = 0;
    for (let i = 0; i < 120; i++) if (moving.update(1 / 60)) steps++;
    expect(steps).toBeGreaterThanOrEqual(22);
    expect(steps).toBeLessThanOrEqual(24);
  });

  it("makes film noise a faint new grey every frame, even while paused", () => {
    const noise = new ProceduralTexture(new TXI("proceduretype random\nchannelscale 4\n0.02\n0.02\n0.02\n0\nchanneltranslate 4\n0.0\n0.0\n0.0\n1"), new Uint8Array(4096), 32, 32, false, seeded());
    expect(noise.update(0)).toBe(true);
    const first = Uint8Array.from(noise.texels);
    expect(noise.update(0)).toBe(true);
    expect(noise.texels).not.toEqual(first);
    for (let i = 0; i < 1024; i++) {
      const [r, g, b, a] = noise.texels.subarray(i * 4, i * 4 + 4);
      expect(r).toBeLessThanOrEqual(5);
      expect([g, b, a]).toEqual([r, r, 255]);
    }
  });

  it("shows the field itself on a one-channel texture", () => {
    const bump = new ProceduralTexture(new TXI("isbumpmap 1\nproceduretype water\ndistort 2"), new Uint8Array(0), 32, 32, true, seeded());
    bump.update(1);
    expect(bump.texels.length).toBe(1024);
  });
});
