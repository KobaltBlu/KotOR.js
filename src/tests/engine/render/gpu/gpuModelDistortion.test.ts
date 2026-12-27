/**
 * Whatever hangs on a stealthed creature is drawn as a ripple with it.
 */
import { describe, expect, it, jest } from '@jest/globals';

import { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';

function makeModel(): GpuOdysseyModel {
  return Object.assign(Object.create(GpuOdysseyModel.prototype), {
    attachments: [], distortion: false, mountedOn: null,
    findNode: () => ({ add: jest.fn() }), removeFromParent: jest.fn(), setScreenReflections: jest.fn(),
  });
}

describe('stealth ripple on held items', () => {
  it('covers a weapon attached after stealth began', () => {
    const body = makeModel(), sword = makeModel();
    body.setDistortion(true);
    body.attachToHook('rhand', sword);
    expect(sword.distortion).toBe(true);
    body.setDistortion(false);
    expect(sword.distortion).toBe(false);
  });

  it('leaves the weapon when it is put away', () => {
    const body = makeModel(), sword = makeModel();
    body.attachToHook('rhand', sword);
    body.setDistortion(true);
    body.detachFromHook(sword);
    expect(sword.distortion).toBe(false);
  });
});
