/**
 * @jest-environment node
 *
 * Only a turret loads the Player's Camera model. A swoop race ignores the
 * field and uses the Models entry with a camerahook, so the HUD the scripts
 * animate (race timer digits, gear chevrons) is the one that is drawn. TSL
 * swoop tracks name mg_camera01 as both Camera and a Model.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { MiniGame } from "@engine/module/minigame/MiniGame";
import { MiniGameType } from "@engine/enums/engine/MiniGameType";

function fakeGame(type: MiniGameType, cameraName: string) {
  const player = {
    cameraName,
    cameraRotate: 0,
    accel_lateral_secs: 1,
    load: jest.fn(async () => undefined),
    loadCamera: jest.fn(async () => true),
    loadModel: jest.fn(async () => undefined),
    loadGunBanks: jest.fn(async () => undefined),
    setCameraHook: jest.fn(),
    getCurrentRoom: jest.fn(),
  };
  const game = {
    type,
    player,
    lateralAccel: 0,
    bindFollowerTrack: async (): Promise<boolean> => true,
    getAttachType: (): number => 0,
  };
  return { game, player };
}

const loadMGPlayer = MiniGame.prototype.loadMGPlayer as (this: unknown) => Promise<void>;

describe("minigame player camera", () => {
  it("a swoop race does not load the Camera model, even when one is named", async () => {
    const { game, player } = fakeGame(MiniGameType.SWOOPRACE, "mg_camera01");
    await loadMGPlayer.call(game);
    expect(player.loadCamera).not.toHaveBeenCalled();
    expect(player.loadModel).toHaveBeenCalled();
    expect(player.setCameraHook).toHaveBeenCalled();
  });

  it("a turret loads the Camera model", async () => {
    const { game, player } = fakeGame(MiniGameType.TURRET, "m03mg_camera");
    await loadMGPlayer.call(game);
    expect(player.loadCamera).toHaveBeenCalled();
  });

  it("a turret without a Camera fails to load", async () => {
    const { game } = fakeGame(MiniGameType.TURRET, "");
    await expect(loadMGPlayer.call(game)).rejects.toThrow(/Camera/);
  });
});
