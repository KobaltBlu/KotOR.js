/**
 * @jest-environment node
 *
 * Swoop obstacle hits.
 *  - The race scripts bounce the swoop off an obstacle by setting a negative
 *    speed; the track then plays backwards instead of freezing, so the swoop
 *    backs out rather than creeping through the obstacle.
 *  - K1 runs the player's OnHitObstacle and the obstacle's OnHitFollower. TSL
 *    runs the obstacle's OnHitFollower when it has one, else the player's
 *    OnHitObstacle.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from "@math";
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ScriptHook } from '@core/enums/module/ScriptHook';

const mockMiniGame: any = { type: 1, bumpPlaneNormal: undefined, lastFollowerHit: undefined };

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'KOTOR', module: { area: { miniGame: null as any } } },
}));
jest.mock('@engine/runtime/context', () => ({
  getDefaultRuntimeContext: () => ({ getModule: () => ({ area: { miniGame: mockMiniGame } }) }),
}));
jest.mock('@engine/module/game-object/GameObject', () => ({
  GameObject: class {
    scripts: Record<string, any> = {};
    container: any;
    sphere: any;
    constructor(){}
  },
}));
jest.mock('@core/resource/GFFObject', () => ({ GFFObject: class {} }));
jest.mock('@engine/render/odyssey', () => ({
  OdysseyObject3D: class {},
}));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: class {} }));
jest.mock('@engine/render/gpu/GameModels', () => ({ GameModels: { create: jest.fn(), empty: jest.fn() } }));
jest.mock('@core/utility/Utility', () => ({ Utility: {} }));
jest.mock('@engine/odyssey', () => ({
  OdysseyModel: class {},
  OdysseyModelAnimationManager: class {},
}));
jest.mock('@engine/loaders', () => ({ MDLLoader: {} }));
jest.mock('@engine/module/minigame/MiniGameGunBank', () => ({ MiniGameGunBank: class {} }));
jest.mock('@engine/module/minigame/MiniGameTrack', () => ({ MiniGameTrack: class { static normalizeName(n: any){ return n; } } }));
jest.mock('@engine/module/minigame/MiniGameObjectArray', () => ({
  MiniGameObjectArray: { register: jest.fn(), unregister: jest.fn() },
}));
jest.mock('@engine/module/minigame/MGTrackFollowerSounds', () => ({ MGTrackFollowerSounds: class {} }));
jest.mock('@engine/module/minigame/MGTrackFollowerAudio', () => ({ MGTrackFollowerAudio: class {} }));
jest.mock('@engine/module/minigame/MGHitCheck', () => ({ hitCheckPart: jest.fn(() => true) }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class {} }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
jest.mock('@engine/module/minigame/MiniGame', () => ({ MiniGame: {} }));
jest.mock('@engine/audio/AudioEngine', () => ({ AudioEngine: { GetAudioEngine: (): any => null } }));
jest.mock('@engine/audio/AudioEmitter', () => ({ AudioEmitter: class {} }));
jest.mock('@engine/module/serialization/MiniGameEnemySerializer', () => ({ miniGameEnemySerializer: {} }));

import { GameState } from '@engine/runtime/GameState';
import { MiniGamePlayer } from '@engine/module/minigame/MiniGamePlayer';
import { MiniGameEnemy } from '@engine/module/minigame/MiniGameEnemy';

function makePlayer(): MiniGamePlayer {
  const p = Object.create(MiniGamePlayer.prototype) as MiniGamePlayer;
  p.scripts = {};
  p.alive = true;
  p.deadBit = false;
  p.running = false;
  p.models = [{}] as any;
  (p as any).hitModelSegReady = true;
  p.hitModelSegFrom = new Vector3(0, 0, 0);
  p.getHitModelWorld = (out: Vector3) => out.set(0, 1, 0);
  return p;
}

function makeObstacle(withHitFollower: boolean){
  const hitbump = {};
  return {
    models: [{ nodes: new Map([['hitbump', hitbump]]) }],
    scripts: withHitFollower ? { [ScriptHook.MGObstacleOnHitFollower]: { run: jest.fn() } } : {},
    onHitFollower: jest.fn(),
  } as any;
}

describe('negative follower speed', () => {
  it('plays the player track backwards', () => {
    const p = makePlayer();
    p.setFollowerSpeed(-19.6);
    expect(p.speed).toBe(-19.6);
    expect(p.trackAnimRate).toBeCloseTo(-0.196);
  });

  it('plays an enemy track backwards', () => {
    const e = Object.create(MiniGameEnemy.prototype) as MiniGameEnemy;
    (e as any).running = false;
    e.setFollowerSpeed(-30);
    expect(e.trackAnimRate).toBeCloseTo(-0.3);
  });
});

describe('obstacle hit scripts', () => {
  it('K1 runs the player OnHitObstacle and the obstacle OnHitFollower', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    const p = makePlayer();
    p.onHitObstacle = jest.fn() as any;
    const o = makeObstacle(true);
    p.tryHitObstacle(o);
    expect(p.onHitObstacle).toHaveBeenCalledTimes(1);
    expect(o.onHitFollower).toHaveBeenCalledTimes(1);
  });

  it('TSL runs only the obstacle OnHitFollower when it has one', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    const p = makePlayer();
    p.onHitObstacle = jest.fn() as any;
    const o = makeObstacle(true);
    p.tryHitObstacle(o);
    expect(o.onHitFollower).toHaveBeenCalledTimes(1);
    expect(p.onHitObstacle).not.toHaveBeenCalled();
  });

  it('TSL runs the player OnHitObstacle when the obstacle has no OnHitFollower', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    const p = makePlayer();
    p.onHitObstacle = jest.fn() as any;
    const o = makeObstacle(false);
    p.tryHitObstacle(o);
    expect(p.onHitObstacle).toHaveBeenCalledTimes(1);
    expect(o.onHitFollower).not.toHaveBeenCalled();
  });
});
