import { describe, expect, jest, test } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => ({}));

import { Vector3 } from '@math';
import { ModelPreview, previewDistance } from '@apps/forge/helpers/ModelPreview';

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

describe('swapping the model', () => {
  const model = (size: number): any => ({ size, rotation: { z: 0 }, position: new Vector3() });
  const makePreview = () => {
    const preview = new ModelPreview() as any;
    // The bounds come from real meshes; only their size matters here.
    preview.measure = (node: any) => {
      node.rotation.z = 0;
      preview.size.set(node.size, node.size, node.size);
      return true;
    };
    const ui: any = {
      camera: { aspect: 1, fov: 50, position: new Vector3(), up: new Vector3(), lookAt: () => undefined, updateProjectionMatrix: () => undefined },
      orbitControls: { target: new Vector3() },
    };
    return { preview, ui };
  };

  test('keeps the angle and the view for a model of the same size, as after undo', () => {
    const { preview, ui } = makePreview();
    const first = model(1);
    preview.update(ui, first, 0.5);
    ui.camera.position.set(3, 4, 5);
    ui.orbitControls.target.set(0, 0, 1);
    const second = model(1.01);
    preview.update(ui, second, 0);
    expect(second.rotation.z).toBeCloseTo(0.5);
    expect(ui.camera.position.toArray()).toEqual([3, 4, 5]);
    expect(ui.orbitControls.target.toArray()).toEqual([0, 0, 1]);
  });

  test('fits a model of another size in, seen from the same side', () => {
    const { preview, ui } = makePreview();
    preview.update(ui, model(1), 0);
    ui.camera.position.set(2, 0, 0);
    preview.update(ui, model(10), 0);
    const { x, y, z } = ui.camera.position;
    expect(x).toBeGreaterThan(10);
    expect([y, z]).toEqual([0, 0]);
  });
});
