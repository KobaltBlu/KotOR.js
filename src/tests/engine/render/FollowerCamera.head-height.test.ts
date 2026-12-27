/**
 * How high the chase camera looks from: the model's camera hook, raised or
 * lowered by the appearance (T3-M4 0.5 up, a Wookiee 0.26 down).
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const game: any = {};
jest.mock('@engine/runtime/GameState', () => ({ get GameState() { return game; } }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { getViewportWidth: () => 1280, getViewportHeight: () => 720 } }));
jest.mock('@engine/controls/Mouse', () => ({ Mouse: {} }));

import { ClientCameraMode } from '@engine/enums/engine/ClientCameraMode';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { FollowerCamera } from '@engine/render/FollowerCamera';

const height = (cameraheightoffset: number) =>
  FollowerCamera.getFolloweeHeadHeight({ getCameraHeight: () => 1, creatureAppearance: { cameraheightoffset } } as any);

describe('a new party leader', () => {
  it('has the follow camera swing behind it, outside combat and conversations', () => {
    const leader = { getFacing: () => 1.5 } as any;
    const turned = (Mode: EngineMode, clientCameraMode: ClientCameraMode) => {
      Object.assign(game, { Mode, clientCameraMode });
      FollowerCamera.facing = 3;
      FollowerCamera.turnBehindNewLeader(leader);
      return FollowerCamera.facing;
    };
    expect(turned(EngineMode.INGAME, ClientCameraMode.ON_A_STICK)).toBeCloseTo(FollowerCamera.behindFacing(leader));
    expect(turned(EngineMode.INGAME, ClientCameraMode.COMBAT)).toBe(3);
    expect(turned(EngineMode.DIALOG, ClientCameraMode.ON_A_STICK)).toBe(3);
  });
});

describe('chase camera head height', () => {
  it('adds the appearance\u2019s own camera height', () => {
    Object.assign(game, { Mode: EngineMode.INGAME, clientCameraMode: ClientCameraMode.ON_A_STICK });
    expect(height(0.5)).toBeCloseTo(1.5);
    expect(height(-0.26)).toBeCloseTo(0.74);
    expect(height(0)).toBe(1);
  });

  it('leaves it out for the combat camera', () => {
    Object.assign(game, { Mode: EngineMode.INGAME, clientCameraMode: ClientCameraMode.COMBAT });
    expect(height(0.5)).toBe(1);
  });
});
