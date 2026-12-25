import { describe, expect, jest, test } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => ({}));

import { previewDistance } from '@apps/forge/helpers/ModelPreview';

/** Share of the view a half extent takes at this distance, measured at the model's near side. */
const share = (half: number, distance: number, fov: number, radius: number) =>
  half / ((distance - radius) * Math.tan((fov * Math.PI) / 360));

describe('preview framing', () => {
  test('a tall creature fits by its height', () => {
    const size = { x: 0.6, y: 0.4, z: 1.8 };
    const radius = Math.hypot(0.6, 0.4) / 2;
    const used = share(0.9, previewDistance(size, 50, 1), 50, radius);
    expect(used).toBeLessThanOrEqual(1);
    expect(used).toBeGreaterThan(0.8);
  });

  test('a long item stays in a narrow preview while it turns', () => {
    const size = { x: 1.2, y: 0.1, z: 0.1 };
    const radius = Math.hypot(1.2, 0.1) / 2;
    const used = share(radius, previewDistance(size, 50, 0.6), 50, radius) / 0.6;
    expect(used).toBeLessThanOrEqual(1);
    expect(used).toBeGreaterThan(0.8);
  });

  test('a tiny or flat model does not put the camera inside it', () => {
    expect(previewDistance({ x: 0, y: 0, z: 0 }, 50, 0)).toBeGreaterThan(0);
  });
});
