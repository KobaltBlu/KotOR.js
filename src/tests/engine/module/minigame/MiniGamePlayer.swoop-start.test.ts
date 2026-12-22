/**
 * @jest-environment node
 *
 * 211TEL race-start wiring: OnAccelerate for gear, OnBrake for TSL hop.
 * Run: npx jest --config jest.audio-priority.config.js src/module/MiniGamePlayer.swoop-start.test.ts --coverage=false
 */
import { describe, expect, it, jest, beforeEach } from '@jest/globals';
import { MiniGameType } from '@engine/enums/engine/MiniGameType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { Vector3 } from '@math';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 'TSL' as string,
    module: {
      area: {
        miniGame: null as any,
      },
    },
  },
}));

jest.mock('@engine/module/game-object/GameObject', () => ({
  GameObject: class {
    scripts: Record<string, any> = {};
  },
}));

jest.mock('@core/resource/GFFObject', () => ({ GFFObject: class {} }));
jest.mock('@engine/render/odyssey', () => ({
  OdysseyModel3D: class {},
  OdysseyObject3D: class {},
}));
jest.mock('@core/utility/Utility', () => ({ Utility: {} }));
jest.mock('@engine/odyssey', () => ({
  OdysseyModel: class {},
  OdysseyModelAnimationManager: class {},
}));
jest.mock('@engine/loaders', () => ({ MDLLoader: {} }));
jest.mock('@engine/module/minigame/MiniGameGunBank', () => ({ MiniGameGunBank: class {} }));
jest.mock('@engine/module/minigame/MiniGameTrack', () => ({ MiniGameTrack: class {} }));
jest.mock('@engine/module/minigame/MiniGameObjectArray', () => ({
  MiniGameObjectArray: { register: jest.fn(), unregister: jest.fn() },
}));
jest.mock('@engine/module/minigame/MGTrackFollowerSounds', () => ({
  MGTrackFollowerSounds: class {},
}));
jest.mock('@engine/module/minigame/MGTrackFollowerAudio', () => ({
  MGTrackFollowerAudio: class {},
}));
jest.mock('@engine/module/minigame/MGHitCheck', () => ({ hitCheckPart: jest.fn() }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class {} }));

jest.mock('@engine/module/minigame/MiniGame', () => ({ MiniGame: {} }));

import { GameState } from '@engine/runtime/GameState';
import { MiniGamePlayer } from '@engine/module/minigame/MiniGamePlayer';

describe('211TEL swoop start script wiring', () => {
  let player: MiniGamePlayer;
  let miniGame: {
    type: MiniGameType;
    jumpSpeed: number;
    setJumpSpeed: (v: number) => void;
  };

  beforeEach(() => {
    miniGame = {
      type: MiniGameType.SWOOPRACE,
      jumpSpeed: 0,
      setJumpSpeed(v: number) {
        this.jumpSpeed = v;
      },
    };
    (GameState as any).GameKey = GameEngineType.TSL;
    (GameState as any).module.area.miniGame = miniGame;

    player = Object.create(MiniGamePlayer.prototype) as MiniGamePlayer;
    player.scripts = {};
  });

  it('onAccelerate runs OnAccelerate script', () => {
    const run = jest.fn();
    player.scripts[ScriptHook.MGPlayerOnAccelerate] = { run } as any;
    player.onAccelerate();
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(player, 0);
  });

  it('jump runs OnBrake, never OnFire', () => {
    const onBrake = jest.fn();
    const onFire = jest.fn();
    player.scripts[ScriptHook.MGPlayerOnBrake] = { run: onBrake } as any;
    player.scripts[ScriptHook.MGPlayerOnFire] = { run: onFire } as any;
    player.jump();
    expect(onBrake).toHaveBeenCalledTimes(1);
    expect(onFire).not.toHaveBeenCalled();
  });

  it('jump does not lift the swoop when OnBrake declines or is missing', () => {
    // Onderon's OnBrake only jumps near the ground; mid-air it does nothing.
    miniGame.jumpSpeed = -12;
    player.scripts[ScriptHook.MGPlayerOnBrake] = { run: jest.fn() } as any;
    player.jump();
    expect(miniGame.jumpSpeed).toBe(-12);
    player.scripts = {};
    player.jump();
    expect(miniGame.jumpSpeed).toBe(-12);
  });

  it('onBrake no-ops when script missing', () => {
    expect(() => player.onBrake()).not.toThrow();
  });

  describe('pinned against the tunnel wall', () => {
    function pinned(x: number) {
      player.playerOffset = new Vector3(x, 0, 0);
      player.origin = new Vector3();
      player.tunnel = { neg: new Vector3(-13, 3, 0), pos: new Vector3(13, 3, 6) } as any;
      player.tunnelInfinite = new Vector3();
      return {
        physicsPrev: { acceleration: new Vector3(-2.4, 0, 0) },
        physicsNext: { acceleration: new Vector3(-2.4, 0, 0) },
      };
    }

    it('TSL drops the sideways speed so steering away starts at once', () => {
      const physics = pinned(-13.5);
      player.keepSwoopInTunnel(physics);
      expect(player.playerOffset.x).toBe(-13);
      expect(physics.physicsPrev.acceleration.x).toBe(0);
      expect(physics.physicsNext.acceleration.x).toBe(0);
    });

    it('TSL keeps the sideways speed inside the tunnel or on a tiny clamp', () => {
      let physics = pinned(-12);
      player.keepSwoopInTunnel(physics);
      expect(physics.physicsNext.acceleration.x).toBe(-2.4);
      physics = pinned(-13.005);
      player.keepSwoopInTunnel(physics);
      expect(physics.physicsNext.acceleration.x).toBe(-2.4);
    });

    it('K1 keeps the sideways speed', () => {
      (GameState as any).GameKey = GameEngineType.KOTOR;
      const physics = pinned(-13.5);
      player.keepSwoopInTunnel(physics);
      expect(player.playerOffset.x).toBe(-13);
      expect(physics.physicsNext.acceleration.x).toBe(-2.4);
    });
  });
});

describe('MIN_RACE_GEAR global number catalog', () => {
  it('SetGlobalNumber persists when Number map has the key (countdown prerequisite)', () => {
    const { GlobalVariableManager } = require('@engine/managers/GlobalVariableManager');
    GlobalVariableManager.Globals.Number.clear();
    GlobalVariableManager.Globals.Number.set('min_race_gear', { name: 'MIN_RACE_GEAR', value: 0 });
    GlobalVariableManager.SetGlobalNumber('MIN_RACE_GEAR', -5);
    expect(GlobalVariableManager.GetGlobalNumber('MIN_RACE_GEAR')).toBe(-5);
    GlobalVariableManager.SetGlobalNumber('MIN_RACE_GEAR', 0);
    expect(GlobalVariableManager.GetGlobalNumber('MIN_RACE_GEAR')).toBe(0);
  });

  it('SetGlobalNumber is a no-op when key is absent from globalcat', () => {
    const { GlobalVariableManager } = require('@engine/managers/GlobalVariableManager');
    GlobalVariableManager.Globals.Number.clear();
    GlobalVariableManager.SetGlobalNumber('MIN_RACE_GEAR', -5);
    expect(GlobalVariableManager.GetGlobalNumber('MIN_RACE_GEAR')).toBe(0);
  });
});
