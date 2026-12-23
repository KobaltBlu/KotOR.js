import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const game: any = {};
jest.mock('@engine/runtime/GameState', () => ({ get GameState() { return game; } }));
jest.mock('@engine/render/FollowerCamera', () => {
  return { FollowerCamera: { getFolloweeHeadHeight: () => 2 } };
});

import { CameraMode } from '@core/enums/dialog/CameraMode';
import { ClientCameraMode } from '@engine/enums/engine/ClientCameraMode';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { soundListener } from '@engine/runtime/soundListener';
import { PerspectiveCamera } from '@gpu/scene/Camera';
import { Node } from '@gpu/scene/Node';
import { Vector3 } from '@math';

const close = (v: Vector3, to: number[]) => v.toArray().forEach((n, i) => expect(n).toBeCloseTo(to[i]));

describe('soundListener', () => {
  let camera: PerspectiveCamera;
  beforeEach(() => {
    camera = new PerspectiveCamera(55, 1, 0.1, 100);
    camera.position.set(0, -4, 2);
    camera.rotation.set(Math.PI / 2, 0, 0); // level, facing +Y
    Object.assign(game, {
      camera, currentCamera: camera, Mode: EngineMode.INGAME, clientCameraMode: ClientCameraMode.ON_A_STICK,
      PartyManager: { getCurrentPlayer: () => ({ position: new Vector3(0, 0, 0) }) },
      CutsceneManager: { cameraState: { mode: CameraMode.DIALOG, cameraID: 7 } },
      module: { area: { cameras: [{ cameraID: 7, micRange: 5 }] } },
    });
  });

  it('hears from most of the way to the head with the chase and combat cameras', () => {
    for (const mode of [ClientCameraMode.ON_A_STICK, ClientCameraMode.COMBAT]) {
      game.clientCameraMode = mode;
      close(soundListener().position, [0, -1, 2]);
    }
  });

  it('faces the way the camera does, tilt included', () => {
    close(soundListener().forward, [0, 1, 0]);
    close(soundListener().up, [0, 0, 1]);
    camera.rotation.set(Math.PI / 4, 0, 0); // half down
    close(soundListener().forward, [0, Math.SQRT1_2, -Math.SQRT1_2]);
    close(soundListener().up, [0, Math.SQRT1_2, Math.SQRT1_2]);
  });

  it('hears from the camera itself when looking around, flying, or filming', () => {
    for (const mode of [ClientCameraMode.FREELOOK, ClientCameraMode.NAVIGATE]) {
      game.clientCameraMode = mode;
      close(soundListener().position, [0, -4, 2]);
    }
    game.clientCameraMode = ClientCameraMode.ON_A_STICK;
    const film = new PerspectiveCamera(55, 1, 0.1, 100);
    film.position.set(30, 0, 0);
    game.currentCamera = film;
    close(soundListener().position, [30, 0, 0]);
  });

  it('hears from ahead of a placed camera in a conversation, by its microphone range', () => {
    game.Mode = EngineMode.DIALOG;
    close(soundListener().position, [0, -4, 2]);
    game.CutsceneManager.cameraState.mode = CameraMode.PLACEABLE;
    close(soundListener().position, [0, 1, 2]);
    game.CutsceneManager.cameraState.cameraID = 99;
    close(soundListener().position, [0, -4, 2]);
  });

  it('follows a camera that hangs on a vehicle', () => {
    const vehicle = new Node();
    vehicle.position.set(10, 0, 0);
    vehicle.add(camera);
    game.Mode = EngineMode.MINIGAME;
    close(soundListener().position, [10, -4, 2]);
  });
});
