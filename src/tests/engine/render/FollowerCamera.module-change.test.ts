/**
 * Leaving a module, or loading a save, in the middle of a fight.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ClientCameraMode } from '@engine/enums/engine/ClientCameraMode';
import { FollowerCamera } from '@engine/render/FollowerCamera';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;
const saved = { TwoDAManager: gs.TwoDAManager, clientCameraMode: gs.clientCameraMode };
const cramped = { distance: '2', pitch: '80' };
const open = { distance: '5', pitch: '70' };

beforeEach(() => {
  gs.TwoDAManager = { datatables: new Map() };
  gs.clientCameraMode = ClientCameraMode.ON_A_STICK;
  FollowerCamera.setCameraStyle(cramped);
  FollowerCamera.setCombatCameraActive(true);
});

afterEach(() => {
  FollowerCamera.resetForUnload();
  Object.assign(gs, saved);
});

describe('the fighting camera when the module changes', () => {
  it('starts the next area with the ordinary camera', () => {
    FollowerCamera.resetForUnload();
    expect(gs.clientCameraMode).toBe(ClientCameraMode.ON_A_STICK);
    expect(FollowerCamera.combatCameraActive).toBe(false);
  });

  it("goes back to the new area's own distance after the next fight", () => {
    FollowerCamera.resetForUnload();
    FollowerCamera.setCameraStyle(open);
    FollowerCamera.setCombatCameraActive(true);
    expect(gs.clientCameraMode).toBe(ClientCameraMode.COMBAT);
    FollowerCamera.setCombatCameraActive(false);
    expect(gs.clientCameraMode).toBe(ClientCameraMode.ON_A_STICK);
    expect(FollowerCamera.maxDistance).toBe(5);
  });

  it('leaves a scripted camera alone', () => {
    gs.clientCameraMode = ClientCameraMode.NAVIGATE;
    FollowerCamera.resetForUnload();
    expect(gs.clientCameraMode).toBe(ClientCameraMode.NAVIGATE);
  });
});
