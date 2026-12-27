/**
 * @jest-environment node
 *
 * K1 parity for minigame hit handling:
 *  - OnHitBullet(1) default: no script re-entry, TargetType mask, no invuln gate
 *  - Dead bit before OnDeath — scripted OnDeath runs once
 *  - Player load acceleration derivation
 *  - Player per-frame auto-acceleration
 *  - Follower hit check trigger / bump paths
 *
 * Run: npx jest src/tests/engine/module/minigame/MiniGame.retail-hits.test.ts --coverage=false
 */
import { afterEach, describe, expect, it, jest, beforeEach } from '@jest/globals';
import { Node } from '@gpu';
import { Line3, Quaternion, Vector3 } from "@math";
import { MiniGameType } from '@engine/enums/engine/MiniGameType';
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
jest.mock('@engine/module/minigame/MGHitCheck', () => ({ hitCheckPart: jest.fn() }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class {} }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
jest.mock('@engine/module/minigame/MiniGame', () => ({ MiniGame: {} }));
jest.mock('@engine/audio/AudioEngine', () => ({ AudioEngine: { GetAudioEngine: (): any => null } }));
jest.mock('@engine/audio/AudioEmitter', () => ({ AudioEmitter: class {} }));
jest.mock('@engine/module/serialization/MiniGameEnemySerializer', () => ({ miniGameEnemySerializer: {} }));

import { MiniGamePlayer } from '@engine/module/minigame/MiniGamePlayer';
import { MiniGameEnemy } from '@engine/module/minigame/MiniGameEnemy';
import { explosionTurn, MiniGameGunBullet } from '@engine/module/minigame/MiniGameGunBullet';
import { MiniGamePlayerSerializer } from '@engine/module/serialization/MiniGamePlayerSerializer';
import { createBulletHitInfo } from '@engine/module/minigame/MGBulletHit';

function makePlayer(): MiniGamePlayer {
  const p = Object.create(MiniGamePlayer.prototype) as MiniGamePlayer;
  p.scripts = {};
  p.alive = true;
  p.deadBit = false;
  p.hit_points = 10;
  p.max_hps = 10;
  p.invince = 0;
  p.invince_period = 1;
  p.lastHPChange = 0;
  p.lastBulletHit = createBulletHitInfo();
  p.models = [];
  p.gunBanks = [];
  p.speed = 50;
  p.speed_min = 10;
  p.speed_max = 50;
  p.accelPerSec = 20;
  p.skipAccelNextFrame = false;
  p.running = false;
  p.trackAnimRate = 0;
  (p as any).track = {};
  (p as any).playAnimation = jest.fn();
  return p;
}

function makeEnemy(): MiniGameEnemy {
  const e = Object.create(MiniGameEnemy.prototype) as MiniGameEnemy;
  e.scripts = {};
  e.alive = true;
  e.deadBit = false;
  e.hit_points = 5;
  e.max_hps = 5;
  e.lastHPChange = 0;
  e.lastBulletHit = createBulletHitInfo();
  e.models = [];
  e.gunBanks = [];
  (e as any).playAnimation = jest.fn();
  return e;
}

describe('OnHitBullet default (SWMG_OnBulletHit) — C1', () => {
  it('skipScript=true does not re-run the OnHitBullet script', () => {
    const p = makePlayer();
    const run = jest.fn();
    p.scripts[ScriptHook.MGPlayerOnHitBullet] = { run } as any;
    p.lastBulletHit.damage = 3;
    p.lastBulletHit.targetType = 1;
    p.onHitBullet(undefined, true);
    expect(run).not.toHaveBeenCalled();
    expect(p.hit_points).toBe(7);
  });

  it('script path runs the script and applies no damage', () => {
    const p = makePlayer();
    const run = jest.fn();
    p.scripts[ScriptHook.MGPlayerOnHitBullet] = { run } as any;
    p.lastBulletHit.damage = 3;
    p.lastBulletHit.targetType = 1;
    p.onHitBullet(undefined, false);
    expect(run).toHaveBeenCalledTimes(1);
    expect(p.hit_points).toBe(10);
  });

  it('damage is gated by target type mask, not by invulnerability', () => {
    const p = makePlayer();
    p.invince = 5;
    p.lastBulletHit.damage = 4;
    p.lastBulletHit.targetType = 2; // enemy-only bullet
    p.onHitBullet(undefined, true);
    expect(p.hit_points).toBe(10);
    p.lastBulletHit.targetType = 3;
    p.onHitBullet(undefined, true);
    expect(p.hit_points).toBe(6);
  });

  it('enemy default applies damage for ENEMY target type', () => {
    const e = makeEnemy();
    e.lastBulletHit.damage = 2;
    e.lastBulletHit.targetType = 2;
    e.onHitBullet(undefined, true);
    expect(e.hit_points).toBe(3);
    e.lastBulletHit.targetType = 1;
    e.onHitBullet(undefined, true);
    expect(e.hit_points).toBe(3);
  });
});

describe('Dead bit before OnDeath — H1', () => {
  it('scripted OnDeath runs once across repeated lethal damage', () => {
    const p = makePlayer();
    const run = jest.fn();
    p.scripts[ScriptHook.MGPlayerOnDeath] = { run } as any;
    p.hit_points = 1;
    for(let i = 0; i < 3; i++){
      p.lastHPChange = -5;
      p.applyQueuedHitPoints();
    }
    expect(run).toHaveBeenCalledTimes(1);
    expect(p.deadBit).toBe(true);
    expect(p.alive).toBe(true);
  });

  it('die(true) (SWMG_OnDeath) still runs the default teardown after the dead bit', () => {
    const e = makeEnemy();
    const run = jest.fn();
    e.scripts[ScriptHook.MGEnemyOnDeath] = { run } as any;
    (e as any).stopTrack = jest.fn();
    (e as any).trackFollowerAudio = { playDeathSound: jest.fn(async () => {}) };
    (e as any).disposeFollower = jest.fn();
    mockMiniGame.removeEnemy = jest.fn();
    mockMiniGame.adoptBullets = jest.fn();
    e.die(false);
    expect(run).toHaveBeenCalledTimes(1);
    e.die(true);
    expect(e.alive).toBe(false);
  });
});

describe('Player acceleration — H2', () => {
  it('derives acceleration from Accel_Secs as retail Load does', () => {
    expect(MiniGamePlayerSerializer.deriveAcceleration(10, 50, 2)).toBe(20);
    expect(MiniGamePlayerSerializer.deriveAcceleration(10, 50, 0)).toBe(40);
    expect(MiniGamePlayerSerializer.deriveAcceleration(10, 50, -1)).toBeUndefined();
    expect(MiniGamePlayerSerializer.deriveAcceleration(60, 50, 2)).toBeUndefined();
  });

  it('auto-accelerates toward max, decelerates above it, and skips one frame after a bump', () => {
    const p = makePlayer();
    p.speed = 10;
    p.applyAutoAcceleration(0.5);
    expect(p.speed).toBe(20);
    p.applyAutoAcceleration(10);
    expect(p.speed).toBe(50);

    p.speed = 80;
    p.applyAutoAcceleration(1);
    expect(p.speed).toBe(60);

    p.speed = 10;
    p.skipAccelNextFrame = true;
    p.applyAutoAcceleration(1);
    expect(p.speed).toBe(10);
    expect(p.skipAccelNextFrame).toBe(false);
    p.applyAutoAcceleration(1);
    expect(p.speed).toBe(30);
  });
});

describe('Follower hit check — H3', () => {
  function makeBumpPlayer(){
    const p = makePlayer();
    const model = new Node();
    model.position.set(0, 0, 0);
    p.models = [model as any];
    p.sphere_radius = 1;
    p.bump_damage = 2;
    p.playerOffset = new Vector3();
    (p as any).container = new Node();
    (p as any).hitModelSegFrom = new Vector3(0, -2, 0);
    (p as any).hitModelSegReady = true;
    (p as any).keepInTunnel = jest.fn();
    (p as any).applySwoopTunnelOffset = jest.fn();
    (p as any).syncWorldSphereAndAudio = jest.fn();
    p.onHitFollower = jest.fn() as any;
    return p;
  }

  function makeBumpEnemy(trigger: boolean, x = 0.5){
    const cur = new Vector3(x, 0, 0);
    return {
      isTrigger: trigger,
      models: [{}],
      sphere_radius: 1,
      invince: 0,
      invince_period: 2,
      bump_damage: 3,
      getHitModelWorld: (out: Vector3) => out.copy(cur),
      getPreviousHitModelWorld: (out: Vector3) => out.copy(cur),
      hit: jest.fn(),
      adjustHitPoints: jest.fn(),
      onHitFollower: jest.fn(),
      lastFollowerHit: undefined as any,
    };
  }

  beforeEach(() => {
    mockMiniGame.type = MiniGameType.SWOOPRACE;
    mockMiniGame.bumpPlaneNormal = (_q: Quaternion, out: Vector3) => out.set(0, 0, 1);
  });

  it('swept sphere test hits when the relative path passes within rSum', () => {
    expect(MiniGamePlayer.sphereIntersectSegment(
      new Vector3(-5, 0.5, 0), new Vector3(5, 0.5, 0), 1)).toBe(true);
    expect(MiniGamePlayer.sphereIntersectSegment(
      new Vector3(-5, 3, 0), new Vector3(5, 3, 0), 1)).toBe(false);
    // No relative motion → no hit (retail 1e-9 guard).
    expect(MiniGamePlayer.sphereIntersectSegment(
      new Vector3(0, 0, 0), new Vector3(0, 0, 0), 1)).toBe(false);
  });

  it('trigger enemy fires OnHitFollower on both sides with no push or damage', () => {
    const p = makeBumpPlayer();
    const enemy = makeBumpEnemy(true);
    const pushed = p.doFollowerHitCheck([enemy as any], false, true);
    expect(pushed).toBe(0);
    expect(p.onHitFollower).toHaveBeenCalledWith(enemy as any);
    expect(enemy.onHitFollower).toHaveBeenCalledWith(p);
    expect(enemy.adjustHitPoints).not.toHaveBeenCalled();
    expect(p.playerOffset.x).toBe(0);
  });

  it('non-trigger enemy is skipped unless DoBumping is set', () => {
    const p = makeBumpPlayer();
    const enemy = makeBumpEnemy(false);
    expect(p.doFollowerHitCheck([enemy as any], false, true)).toBe(0);
    expect(enemy.onHitFollower).not.toHaveBeenCalled();
  });

  it('bump pushes the player out, damages both sides and resets speed; no one-shot latch', () => {
    const p = makeBumpPlayer();
    const enemy = makeBumpEnemy(false);
    p.speed = 50;
    const pushed = p.doFollowerHitCheck([enemy as any], true, true);
    expect(pushed).toBe(1);
    // Enemy at x=0.5 → player pushed toward −x to rSum + 0.1 from the enemy.
    expect(p.playerOffset.x).toBeCloseTo(0.5 - 2.1, 5);
    expect(enemy.hit).toHaveBeenCalledTimes(1);
    expect(enemy.adjustHitPoints).toHaveBeenCalledWith(-2, 0);
    expect(enemy.invince).toBe(2);
    expect(p.speed).toBe(p.speed_min);
    expect(p.hit_points).toBe(10 - 3);
    expect(p.skipAccelNextFrame).toBe(true);
    expect(p.onHitFollower).toHaveBeenCalledTimes(1);
    expect(enemy.onHitFollower).toHaveBeenCalledTimes(1);

    // Later contact (invulnerability expired) fires again.
    p.invince = 0;
    enemy.invince = 0;
    p.doFollowerHitCheck([enemy as any], true, true);
    expect(enemy.onHitFollower).toHaveBeenCalledTimes(2);
    expect(enemy.adjustHitPoints).toHaveBeenCalledTimes(2);
  });

  describe('in TSL', () => {
    const GameState = (jest.requireMock('@engine/runtime/GameState') as any).GameState;
    beforeEach(() => { GameState.GameKey = 'TSL'; });
    afterEach(() => { GameState.GameKey = 'KOTOR'; });

    it('pushes straight away and farther, keeps the speed and protects for twice the period', () => {
      const p = makeBumpPlayer();
      p.models[0].position.set(0, 0, 0.3);
      const enemy = makeBumpEnemy(false, 0.4);
      expect(p.doFollowerHitCheck([enemy as any], true, true)).toBe(1);
      // From (0.4, 0, 0) through the player at (0, 0, 0.3), out to 1 + 1 + 1.1.
      expect(p.playerOffset.x).toBeCloseTo(0.4 - 0.8 * 3.1, 5);
      expect(p.playerOffset.z).toBeCloseTo(0.6 * 3.1 - 0.3, 5);
      expect(p.speed).toBe(50);
      expect(p.invince).toBe(2 * p.invince_period);
      expect(p.hit_points).toBe(10 - 3);
      expect(p.skipAccelNextFrame).toBe(true);
    });

    it('does not turn the push into the hook frame', () => {
      const p = makeBumpPlayer();
      const hook = new Node();
      hook.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
      hook.add((p as any).container);
      hook.updateMatrixWorld(true);
      p.doFollowerHitCheck([makeBumpEnemy(false) as any], true, true);
      expect(p.playerOffset.x).toBeCloseTo(0.5 - 3.1, 5);
      expect(p.playerOffset.y).toBeCloseTo(0, 5);
    });

    it('measures between the two paths, not the relative one', () => {
      const v = (x: number, y: number) => new Vector3(x, y, 0);
      const between = MiniGamePlayer.distanceBetweenSegments;
      expect(between(v(0, 0), v(0, 10), v(-5, 5), v(5, 5))).toBeCloseTo(0);
      expect(between(v(0, 0), v(0, 10), v(3, 2), v(3, 2))).toBeCloseTo(3);
      expect(between(v(0, 0), v(0, 10), v(0, 14), v(9, 14))).toBeCloseTo(4);
      expect(between(v(0, 0), v(0, 10), v(2, -5), v(2, 20))).toBeCloseTo(2);
      expect(between(v(1, 1), v(1, 1), v(4, 5), v(4, 5))).toBeCloseTo(5);
    });
  });

  it('later passes push but raise no events', () => {
    const p = makeBumpPlayer();
    const enemy = makeBumpEnemy(false);
    p.invince = 5;
    expect(p.doFollowerHitCheck([enemy as any], true, false)).toBe(1);
    expect(enemy.onHitFollower).not.toHaveBeenCalled();
    expect(enemy.adjustHitPoints).not.toHaveBeenCalled();
  });
});

describe('Swoop bank animation — M1', () => {
  it('full stick ramps through intermediate bank levels over ~0.25 s', () => {
    const p = makePlayer();
    p.bankMagnitude = 0;
    p.bankLevel = 0;
    p.bankDecayLatched = false;
    const levels: number[] = [];
    for(let i = 0; i < 20; i++){
      p.updateBankAnimation(1, 1 / 60);
      levels.push(p.bankLevel);
    }
    expect(levels[0]).toBeLessThan(10);
    expect(new Set(levels).size).toBeGreaterThan(3);
    expect(levels[levels.length - 1]).toBe(10);
  });
});

describe('What TSL does differently', () => {
  const GameState = (jest.requireMock('@engine/runtime/GameState') as any).GameState;
  afterEach(() => {
    GameState.GameKey = 'KOTOR';
    mockMiniGame.type = 1;
    delete mockMiniGame.lateralAccel;
  });

  it('keeps the swoop level while steering is switched off', () => {
    const lean = (game: string, lateralAccel: number) => {
      GameState.GameKey = game;
      mockMiniGame.lateralAccel = lateralAccel;
      const p = makePlayer();
      Object.assign(p, { bankMagnitude: 0, bankLevel: 0, bankDecayLatched: false });
      for(let i = 0; i < 20; i++){ p.updateBankAnimation(1, 1 / 60); }
      return p.bankLevel;
    };
    expect(lean('TSL', 0)).toBe(0);
    expect(lean('TSL', 60)).toBe(10);
    expect(lean('KOTOR', 0)).toBe(10);
  });

  it('lets an obstacle without a script kill, except in a TSL race', () => {
    const dies = (game: string, type: number) => {
      GameState.GameKey = game;
      mockMiniGame.type = type;
      const p = makePlayer(), e = makeEnemy();
      p.die = jest.fn() as any;
      e.die = jest.fn() as any;
      p.onHitObstacle({} as any, true);
      e.onHitObstacle(true);
      return [(p.die as any).mock.calls.length, (e.die as any).mock.calls.length];
    };
    expect(dies('KOTOR', MiniGameType.SWOOPRACE)).toEqual([1, 1]);
    expect(dies('TSL', MiniGameType.SWOOPRACE)).toEqual([0, 0]);
    expect(dies('TSL', MiniGameType.TURRET)).toEqual([1, 1]);
  });
});

describe('The last lap', () => {
  it('plays the track once instead of looping it', () => {
    const { GpuOdysseyModel } = jest.requireMock('@engine/render/gpu/GpuOdysseyModel') as any;
    for(const f of [makePlayer(), makeEnemy()]){
      const track = Object.assign(new GpuOdysseyModel(), { odysseyAnimations: [{}], animationManager: {}, playAnimation: jest.fn() });
      (f as any).track = track;
      for(const [loops, loop] of [[1, false], [-1, true], [3, true]] as [number, boolean][]){
        f.num_loops = loops;
        f.ensureTrackAnimation();
        expect(track.playAnimation).toHaveBeenLastCalledWith(track.odysseyAnimations[0], loop);
      }
    }
  });
});

describe('Where scripts put the player', () => {
  it('keeps a turret offset in range and turns the turret by it', () => {
    mockMiniGame.type = MiniGameType.TURRET;
    const p = makePlayer();
    Object.assign(p, {
      playerOffset: new Vector3(), rotation: new Vector3(), origin: { x: 0, y: 0, z: 0 },
      tunnel: { neg: { x: -10, y: 0, z: 0 }, pos: { x: 45, y: 0, z: 0 } }, tunnelInfinite: { x: 0, y: 0, z: 1 },
    });
    p.setOffset({ x: 90, y: 0, z: 180 });
    expect(p.playerOffset.toArray()).toEqual([45, 0, 180]);
    expect(p.rotation.z).toBeCloseTo(Math.PI);
    mockMiniGame.type = 1;
  });

  it('moves the player with the origin only until they start', () => {
    const p = makePlayer();
    Object.assign(p, { playerOffset: new Vector3(), origin: { x: 0, y: 0, z: 0 } });
    p.setOrigin({ x: 1, y: 2, z: 3 });
    expect(p.playerOffset.toArray()).toEqual([1, 2, 3]);
    p.running = true;
    p.setOrigin({ x: 9, y: 9, z: 9 });
    expect(p.playerOffset.toArray()).toEqual([1, 2, 3]);
    expect(p.origin.x).toBe(9);
  });
});

describe('Player fire / OnFire — M3', () => {
  it('fire() only fires gun banks; OnFire is left to the startfire event', () => {
    const p = makePlayer();
    const run = jest.fn();
    p.scripts[ScriptHook.MGPlayerOnFire] = { run } as any;
    const bankFire = jest.fn();
    p.gunBanks = [{ fire: bankFire } as any];
    p.fire();
    expect(bankFire).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('Bullet dispatch — M4', () => {
  function makeBullet(shooter: any){
    const b = Object.create(MiniGameGunBullet.prototype) as MiniGameGunBullet;
    b.owner = { owner: shooter } as any;
    b.hit = false;
    b.exploding = false;
    b.damage_amt = 2;
    b.target_type = 2;
    b.collision_sound = '';
    b.lastHitPoint = new Vector3();
    b.lastHitNormal = new Vector3();
    return b;
  }

  it('enemy bullets skip their own shooter but can hit another enemy', () => {
    const shooter = makeEnemy();
    const other = makeEnemy();
    mockMiniGame.player = undefined;
    mockMiniGame.enemies = [other, shooter];
    mockMiniGame.obstacles = [];
    mockMiniGame.recordBulletHit = jest.fn();
    const b = makeBullet(shooter);
    const hits = jest.fn((_t: any): boolean => true);
    (b as any).hitsFollower = hits;
    b.doHitCheck();
    expect(hits).not.toHaveBeenCalledWith(shooter);
    expect(other.hit_points).toBe(3);
    expect(other.lastBulletHit.shooter).toBe(shooter);
  });

  it('removes the obstacle it hits in TSL, after a second hit', () => {
    const GameState = (jest.requireMock('@engine/runtime/GameState') as any).GameState;
    const run = (game: string) => {
      GameState.GameKey = game;
      const obstacle = { onHitBullet: jest.fn(), lastBulletHit: createBulletHitInfo() };
      Object.assign(mockMiniGame, { player: undefined, enemies: [], obstacles: [obstacle], recordBulletHit: jest.fn(), destroyMiniGameObject: jest.fn() });
      const b = makeBullet(undefined);
      (b as any).hitsObstacle = () => true;
      b.doHitCheck();
      return [obstacle.onHitBullet.mock.calls.length, mockMiniGame.destroyMiniGameObject.mock.calls.length];
    };
    expect(run('KOTOR')).toEqual([1, 0]);
    expect(run('TSL')).toEqual([2, 1]);
    GameState.GameKey = 'KOTOR';
  });

  it('vanishes without a blast in the Onderon turret fight', () => {
    const GameState = (jest.requireMock('@engine/runtime/GameState') as any).GameState;
    const explodes = (game: string, filename: string) => {
      GameState.GameKey = game;
      GameState.module.filename = filename;
      const b = makeBullet(undefined);
      b.life = 0;
      (b as any).model = Object.assign(new Node(), { odysseyAnimationMap: new Map([['explode', { length: 2 }]]), playAnimation: jest.fn() });
      b.playExplodeThenCull();
      return b.exploding;
    };
    expect(explodes('TSL', '505OND')).toBe(false);
    expect(explodes('TSL', '421DXN')).toBe(true);
    delete GameState.module.filename;
    GameState.GameKey = 'KOTOR';
  });

  it('explodes at the point of impact, pointing away from the surface', () => {
    const b = makeBullet(undefined);
    b.life = 0;
    b.lastHitPoint.set(1, 2, 3);
    b.lastHitNormal.set(0, 1, 0);
    const model = Object.assign(new Node(), { odysseyAnimationMap: new Map([['explode', { length: 2 }]]), playAnimation: jest.fn() });
    (b as any).model = model;
    b.playExplodeThenCull();
    expect(model.position.toArray()).toEqual([1, 2, 3]);
    for(const n of [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 0, -1], [0.6, 0, -0.8]]){
      const normal = new Vector3(...(n as [number, number, number]));
      const nose = new Vector3(0, 1, 0).applyQuaternion(explosionTurn(normal, new Quaternion()));
      expect(nose.distanceTo(normal)).toBeLessThan(1e-5);
    }
  });

  it('keeps the shots of a destroyed enemy in the air, where they still hit', () => {
    const { MiniGame } = jest.requireActual('@engine/module/minigame/MiniGame') as any;
    const mg = Object.create(MiniGame.prototype);
    const shot = { update: jest.fn((_delta: number) => true), doHitCheck: jest.fn(), disposeBullet: jest.fn() };
    const enemy = { gunBanks: [{ bullets: [shot] }], update: jest.fn(), models: [] as any[], disposeFollower: jest.fn() };
    const player = { alive: true, running: true, deadBit: true, gunBanks: [] as any[], update: jest.fn() };
    Object.assign(mg, { enemies: [], dyingEnemies: [enemy], obstacles: [], looseBullets: [], player });
    mg.tick(0.1);
    expect(enemy.disposeFollower).toHaveBeenCalled();
    expect(enemy.gunBanks[0].bullets).toEqual([]);
    expect(shot.update).toHaveBeenCalledWith(0.1);
    expect(shot.doHitCheck).toHaveBeenCalledTimes(1);
    shot.update.mockReturnValue(false);
    mg.tick(0.1);
    expect(mg.looseBullets).toEqual([]);
  });

  it('follower without a hitbullet part is never hit (no sphere fallback)', () => {
    const b = makeBullet(undefined);
    b.directionLine = new Line3(new Vector3(), new Vector3(0, 1, 0));
    const target: any = { models: [{ nodes: new Map(), getObjectByName: (): undefined => undefined }], sphere: { containsPoint: () => true } };
    expect(b.hitsFollower(target)).toBe(false);
  });
});

describe('Gun bank OnFire from synthetic startfire', () => {
  it('starting the "fire" anim runs owner OnFire even when the MDL has no startfire key (K1 mgg_null)', async () => {
    const actual = jest.requireActual('@engine/module/minigame/MiniGameGunBank') as any;
    const { GpuOdysseyModel } = jest.requireMock('@engine/render/gpu/GpuOdysseyModel') as any;
    const bank = Object.create(actual.MiniGameGunBank.prototype);
    const gun = Object.create(GpuOdysseyModel.prototype);
    gun.odysseyAnimationMap = new Map([['fire', { events: [{ name: 'fire0' }] }]]);
    gun.playAnimation = jest.fn();
    const onFire = jest.fn();
    bank.owner = { onFire, lastBulletFired: { damage: 0, targetType: 0 } };
    bank.guns = [gun];
    bank.gunFireTimers = [0];
    bank.pendingFallbackFire = [false];
    bank.proto_bullet = { rate_of_fire: 1, damage_amt: 3, target_type: 2 };
    bank.disabled = false;
    bank.isPlayer = true;
    bank.fire();
    expect(onFire).toHaveBeenCalledTimes(1);
    expect(bank.owner.lastBulletFired.damage).toBe(3);
    // Cooldown: no second OnFire until the rate timer expires.
    bank.fire();
    expect(onFire).toHaveBeenCalledTimes(1);
  });
});
