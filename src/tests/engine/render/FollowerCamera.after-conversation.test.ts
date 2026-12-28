/**
 * Where the camera is when a conversation ends.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ClientCameraMode } from '@engine/enums/engine/ClientCameraMode';
import { FollowerCamera } from '@engine/render/FollowerCamera';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;

describe('the camera after a conversation', () => {
  beforeEach(() => {
    jest.spyOn(FollowerCamera, 'snapToChasePosition').mockImplementation(() => {});
    FollowerCamera.facing = 2;
    FollowerCamera.focusObject = undefined;
  });

  it('is behind the leader', () => {
    const leader: any = { getFacing: () => 1, position: { x: 0, y: 0, z: 0 } };
    gs.PartyManager = { getCurrentPlayer: () => leader };
    gs.clientCameraMode = ClientCameraMode.ON_A_STICK;
    FollowerCamera.returnFromConversation();
    expect(FollowerCamera.facing).toBeCloseTo(FollowerCamera.behindFacing(leader), 5);
  });

  it('faces the target in a fight', () => {
    const target = { position: { x: 0, y: 5, z: 0 } };
    const leader: any = { getFacing: () => 1, position: { x: 0, y: 0, z: 0 }, combatData: { lastAttackTarget: target } };
    gs.PartyManager = { getCurrentPlayer: () => leader };
    gs.clientCameraMode = ClientCameraMode.COMBAT;
    FollowerCamera.returnFromConversation();
    // On the far side of the leader from the target: straight down the y axis.
    expect(Math.sin(FollowerCamera.facing)).toBeCloseTo(-1, 5);
  });
});
