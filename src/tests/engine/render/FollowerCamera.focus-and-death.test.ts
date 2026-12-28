/**
 * The camera turning to a target the player cycles to, and the camera over
 * a fallen party.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it } from '@jest/globals';
import { MathUtils, Vector3 } from '@math';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ClientCameraMode } from '@engine/enums/engine/ClientCameraMode';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { FollowerCamera } from '@engine/render/FollowerCamera';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;
const DT = 1 / 60;
const area: any = { rooms: [], doors: [], creatures: [] };
const leader: any = { position: new Vector3(), getFacing: () => 0 };

/** Degrees from the middle of the view to the target, left positive. */
const offCentre = (target: any) => {
  const view = FollowerCamera.facing + Math.PI;
  const to = Math.atan2(target.position.y, target.position.x);
  return MathUtils.radToDeg(FollowerCamera.shortestAngleDiff(view, to));
};
const run = (seconds: number) => {
  for(let t = 0; t < seconds; t += DT) FollowerCamera.update(DT, area);
};

beforeEach(() => {
  gs.GameKey = GameEngineType.KOTOR;
  gs.Mode = EngineMode.INGAME;
  gs.clientCameraMode = ClientCameraMode.ON_A_STICK;
  gs.CameraDebugZoom = 1;
  gs.iniConfig = undefined;
  gs.module = undefined;
  gs.PartyManager = { getCurrentPlayer: () => leader, party: [leader] };
  FollowerCamera.deathCamActive = FollowerCamera.freeLookActive = false;
  FollowerCamera.speed = 0;
  FollowerCamera.focusObject = undefined;
  FollowerCamera.maxDistance = FollowerCamera.distance = 3.2;
  FollowerCamera.pitch = FollowerCamera.stylePitch = MathUtils.degToRad(83);
  FollowerCamera.facing = -Math.PI / 2;
  run(DT);
});

describe('a target the player cycles to', () => {
  it('does not turn the camera when it was spotted in free look', () => {
    FollowerCamera.freeLookActive = true;
    FollowerCamera.setFocusObject({ position: new Vector3(-10, 5, 0) } as any);
    expect(FollowerCamera.focusObject).toBeUndefined();
  });

  it('ends up fifteen degrees to the side it was on', () => {
    const left = { position: new Vector3(-10, 5, 0) } as any;
    FollowerCamera.setFocusObject(left);
    run(5);
    expect(offCentre(left)).toBeCloseTo(15, 1);

    const right = { position: new Vector3(12, 2, 0) } as any;
    FollowerCamera.setFocusObject(right);
    run(5);
    expect(offCentre(right)).toBeCloseTo(-15, 1);
  });

  it('is let go once it is near the middle of the view', () => {
    FollowerCamera.setFocusObject({ position: new Vector3(0.5, 8, 0) } as any);
    run(DT);
    expect(FollowerCamera.focusObject).toBeUndefined();
  });
});

describe('the camera over a fallen party', () => {
  it('climbs until it looks straight down from three metres', () => {
    const fallen = { position: new Vector3(4, 4, 1) } as any;
    FollowerCamera.beginDeathCamera(fallen);
    run(15);
    const { position } = FollowerCamera.camera;
    expect(MathUtils.radToDeg(FollowerCamera.pitch)).toBeLessThan(1);
    expect(position.z).toBeCloseTo(4, 1);
    expect(Math.hypot(position.x - 4, position.y - 4)).toBeLessThan(0.1);
    FollowerCamera.endDeathCamera();
  });

  it('stops short of a wall', () => {
    const walkmesh = {
      aabbNodes: [1], getAABBCollisionFaces: () => [{}], raycast: () => [{ distance: 1.5 }],
    };
    gs.module = { area: { rooms: [{ collisionManager: { walkmesh } }], doors: [] } };
    FollowerCamera.beginDeathCamera({ position: new Vector3() } as any);
    run(DT);
    expect(FollowerCamera.deathDistance).toBeCloseTo(1.25, 5);
    FollowerCamera.endDeathCamera();
  });
});
