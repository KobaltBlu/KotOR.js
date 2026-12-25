/**
 * Material and grass trample uploads send only what changed: a copy built
 * from the uploads must always equal the whole data.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { MaterialRegistry } from '@gpu/render/MaterialRegistry';
import { Material } from '@gpu/scene/Material';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { GrassTrampleField } from '@engine/managers/grass/GrassTrampleField';

const random = (() => { let seed = 11; return () => (seed = (seed * 16807) % 2147483647) / 2147483647; })();

describe('partial uploads', () => {
  it('keeps the material buffer equal to what is staged', () => {
    let remote = new Uint8Array(0), sent = 0;
    const device = {
      createBuffer: (d: { size: number }) => { remote = new Uint8Array(d.size); return { destroy: () => {} }; },
      queue: { writeBuffer: (_b: unknown, offset: number, data: ArrayBuffer, from: number, size: number) => { sent += size; remote.set(new Uint8Array(data, from, size), offset); } },
    } as unknown as GPUDevice;
    const registry = new MaterialRegistry(device, 4);
    const staged = () => new Uint8Array((registry as unknown as { f32: Float32Array }).f32.buffer);
    const materials = Array.from({ length: 30 }, () => new Material());
    for (let step = 0; step < 400; step++) {
      if (step % 20 === 0) for (let i = 0; i < 12; i++) materials.push(new Material());
      if (random() < 0.1) registry.release(materials[Math.floor(random() * materials.length)]);
      for (let i = 0; i < 3; i++) {
        const material = materials[Math.floor(random() * materials.length)];
        material.opacity = random();
        material.version++;
      }
      for (const material of materials) registry.acquire(material);
      registry.flush();
      expect(Buffer.compare(remote, staged())).toBe(0);
    }
    expect(sent).toBeLessThan(400 * remote.length / 4);
    sent = 0;
    registry.flush();
    expect(sent).toBe(0);
  });

  it('keeps a trample texture equal to the field, whoever takes the changes', () => {
    const field = new GrassTrampleField(128);
    const taker = () => {
      const copy = new Uint8Array(field.pixels.length);
      let version = -1, texels = 0;
      return {
        take() {
          texels = 0;
          field.takeChanges(version, (x, y, width, height) => {
            texels += width * height;
            for (let row = y; row < y + height; row++) {
              const start = (row * field.size + x) * 4;
              copy.set(field.pixels.subarray(start, start + width * 4), start);
            }
          });
          version = field.version;
          return texels;
        },
        copy,
      };
    };
    const one = taker(), other = taker();
    let x = 0, y = 0;
    for (let step = 0; step < 900; step++) {
      x += (random() - 0.5) * 2;
      y += (random() - 0.5) * 2;
      field.setFocus(x, y);
      if (random() < 0.4) field.stamp(x + random() * 8 - 4, y + random() * 8 - 4, 0.6, random() * 4, random(), 1, 1 / 60);
      if (random() < 0.01) field.clear();
      field.update(random() < 0.1 ? 0 : 1 / 60);
      const from = random() < 0.05 ? other : one;
      from.take();
      expect(Buffer.compare(from.copy, field.pixels)).toBe(0);
    }
  });

  it('sends one footprint as a small patch, and nothing once nothing changes', () => {
    const field = new GrassTrampleField(128);
    const sent = (since: number) => { let texels = 0; field.takeChanges(since, (_x, _y, width, height) => { texels += width * height; }); return texels; };
    expect(sent(-1)).toBe(128 * 128);
    field.setFocus(0, 0);
    let version = field.version;
    field.stamp(3, 3, 0.6, 0, 0, 1, 1 / 60);
    field.update(1 / 60);
    const patch = sent(version);
    expect(patch).toBeGreaterThan(0);
    // At most six texels across, in one band of 32 rows.
    expect(patch).toBeLessThanOrEqual(6 * 32);
    version = field.version;
    expect(sent(version)).toBe(0);
  });
});
