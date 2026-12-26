/**
 * How far the area camera draws: each area starts from the game's own distances.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { getViewportWidth: () => 1280, getViewportHeight: () => 720 } }));
jest.mock('@engine/controls/Mouse', () => ({ Mouse: {} }));

import { FollowerCamera } from '@engine/render/FollowerCamera';

describe('area draw distance', () => {
  it('goes back to 0.1 m and 10 km after a minigame set its own', () => {
    const camera = FollowerCamera.camera;
    Object.assign(camera, { near: 1, far: 400 });
    camera.updateProjectionMatrix();
    const minigame = camera.projectionMatrix.elements.slice();
    FollowerCamera.resetClipDistances();
    expect(camera.near).toBe(0.1);
    expect(camera.far).toBe(10000);
    expect(camera.projectionMatrix.elements).not.toEqual(minigame);
  });
});
