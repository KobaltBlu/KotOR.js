/**
 * @jest-environment node
 *
 * Enemy guns fire when the player is lined up from the gun's mount, and TSL
 * adds the player's speed and facing to the player's own shots.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Node } from '@gpu';
import { MathUtils, Quaternion, Vector3 } from '@math';

const mockArea: any = { miniGame: {} };
jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameKey: 'KOTOR' } }));
jest.mock('@engine/runtime/context', () => ({
  getDefaultRuntimeContext: () => ({ getModule: () => ({ area: mockArea }) }),
}));
jest.mock('@engine/module/game-object/GameObject', () => ({ GameObject: class {} }));
jest.mock('@core/resource/GFFObject', () => ({ GFFObject: class {} }));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: class {} }));
jest.mock('@engine/render/gpu/GameModels', () => ({ GameModels: {} }));
jest.mock('@engine/loaders', () => ({ MDLLoader: {} }));
jest.mock('@engine/odyssey', () => ({ OdysseyModel: class {} }));
jest.mock('@engine/module/serialization/MiniGameGunBankSerializer', () => ({ miniGameGunBankSerializer: {} }));
jest.mock('@engine/module/minigame/MiniGameGunBullet', () => ({ MiniGameGunBullet: class {} }));
jest.mock('@engine/module/minigame/MGBulletHit', () => ({ playMG3DOneShot: jest.fn() }));

import { GameState } from '@engine/runtime/GameState';
import { AuroraAnimationFlag } from '@core/enums/animation/AuroraAnimationFlag';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { MiniGameGunBank } from '@engine/module/minigame/MiniGameGunBank';

const facing = (degrees: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), MathUtils.degToRad(degrees));

/** A bank with one gun mounted at the origin, its mount turned by `degrees`. */
function bankFacing(degrees: number){
  const mount = new Node(), gun = new Node();
  mount.quaternion.copy(facing(degrees));
  mount.add(gun);
  const bank = Object.create(MiniGameGunBank.prototype) as MiniGameGunBank;
  Object.assign(bank, { guns: [gun], sensingRadius: 100, horizSpread: 70, vertSpread: 70 });
  return { bank, gun };
}

const playerAt = (x: number, y: number, z = 0): any => ({
  alive: true, speed: 100, models: [] as Node[],
  getTargetPosition: (out: Vector3) => out.set(x, y, z),
  getTargetAimPoint: (out: Vector3) => out.set(x, y, z),
});

beforeEach(() => { (GameState as any).GameKey = GameEngineType.KOTOR; });

describe('when an enemy gun may fire', () => {
  it('fires at a player ahead of the mount, not beside or behind it', () => {
    const { bank } = bankFacing(0);
    expect(bank.isPlayerInSensingRange(playerAt(0, 50))).toBe(true);
    expect(bank.isPlayerInSensingRange(playerAt(50, 5))).toBe(false);
    expect(bank.isPlayerInSensingRange(playerAt(0, -50))).toBe(false);
  });

  it('follows the mount when the ship turns', () => {
    const { bank } = bankFacing(180);
    expect(bank.isPlayerInSensingRange(playerAt(0, -50))).toBe(true);
    expect(bank.isPlayerInSensingRange(playerAt(0, 50))).toBe(false);
  });

  it('gives the same answer after the gun itself has turned', () => {
    const { bank } = bankFacing(0);
    mockArea.miniGame.player = playerAt(-60, 60);
    bank.updateGunTracking();
    expect(bank.isPlayerInSensingRange()).toBe(true);
    mockArea.miniGame.player = playerAt(-60, 5);
    bank.updateGunTracking();
    expect(bank.isPlayerInSensingRange()).toBe(false);
  });

  it('holds fire out of range, and the gun goes back to rest', () => {
    const { bank, gun } = bankFacing(0);
    mockArea.miniGame.player = playerAt(-30, 30);
    bank.updateGunTracking();
    expect(gun.quaternion.angleTo(new Quaternion())).toBeGreaterThan(0.5);
    mockArea.miniGame.player = playerAt(0, 101);
    bank.updateGunTracking();
    expect(bank.isPlayerInSensingRange()).toBe(false);
    expect(gun.quaternion.angleTo(new Quaternion())).toBeCloseTo(0);
  });
});

describe('an enemy gun bank', () => {
  it('counts as targeting without a sensing radius; the player bank never does', () => {
    const { bank } = bankFacing(0);
    bank.sensingRadius = 0;
    expect(bank.isTargetting()).toBe(true);
    bank.isPlayer = true;
    expect(bank.isTargetting()).toBe(false);
  });

  it('turns a destroyed gun back to its mount before it plays "die"', () => {
    const { bank } = bankFacing(0);
    const { GpuOdysseyModel } = jest.requireMock('@engine/render/gpu/GpuOdysseyModel') as any;
    const gun = Object.assign(new GpuOdysseyModel(), {
      bonesInitialized: true, quaternion: facing(40), playAnimation: jest.fn(),
      odysseyAnimationMap: new Map([['die', {}]]),
    });
    Object.assign(bank, { guns: [gun], dyingGunFlags: [] });
    bank.die();
    expect(gun.quaternion.angleTo(new Quaternion())).toBeCloseTo(0);
    expect(gun.playAnimation).toHaveBeenCalled();
  });

  it('goes back to a looping "ready" after each shot', () => {
    const { bank } = bankFacing(0);
    const { GpuOdysseyModel } = jest.requireMock('@engine/render/gpu/GpuOdysseyModel') as any;
    const ready = { name: 'ready' };
    const play = jest.fn();
    const gun = Object.assign(new GpuOdysseyModel(), {
      playAnimation: jest.fn(), odysseyAnimationMap: new Map<string, any>([['fire', { events: [{ name: 'fire0' }] }], ['ready', ready]]),
      animationManager: { runs: [], playAnimation: play },
    });
    Object.assign(bank, { guns: [gun], gunFireTimers: [0], pendingFallbackFire: [false], owner: {} });
    bank.fire();
    expect(play).toHaveBeenCalledWith(ready, AuroraAnimationFlag.LOOPING | AuroraAnimationFlag.QUEUE, expect.objectContaining({ loop: true }));
  });
});

describe("the player's shots", () => {
  const bullet = (): any => ({ speed: 0.2, quaternion: new Quaternion(), direction: new Vector3(0, 1, 0) });
  function fire(game: GameEngineType, ownerIsPlayer = true){
    (GameState as any).GameKey = game;
    const { bank } = bankFacing(0);
    const player = playerAt(0, 0), body = new Node();
    body.quaternion.copy(facing(90));
    player.models = [body];
    mockArea.miniGame.player = player;
    (bank as any).owner = ownerIsPlayer ? player : {};
    const shot = bullet();
    (bank as any).addPlayerMotion(shot);
    return shot;
  }

  it("gain the player's speed and facing in TSL", () => {
    const shot = fire(GameEngineType.TSL);
    expect(shot.speed).toBeCloseTo(100.2);
    expect(shot.direction.distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(1e-6);
  });

  it('are left alone in K1, and so are enemy shots', () => {
    expect(fire(GameEngineType.KOTOR).speed).toBe(0.2);
    expect(fire(GameEngineType.TSL, false).speed).toBe(0.2);
  });
});

describe('a list of gun banks', () => {
  const struct = (fields: Record<string, any>): any => ({
    hasField: (label: string) => label in fields,
    getFieldByLabel: (label: string) => label in fields ? { getValue: () => fields[label], getFieldStruct: () => fields[label] } : undefined,
  });
  const bullet = { Bullet_Model: 'mgb_a', Damage: 1, Lifespan: 1, Rate_Of_Fire: 1, Speed: 1, Target_Type: 1 };
  const { Speed, ...unfinished } = bullet;
  const entry = (id: number, more: Record<string, any> = {}) => struct({ BankID: id, Gun_Model: 'mgg_a', Bullet: struct(bullet), ...more });

  beforeEach(() => { (jest.requireMock('@core/resource/GFFObject') as any).GFFObject.FromStruct = (s: any) => s; });

  it('keeps the BankIDs and leaves out repeated and unfinished entries', () => {
    const banks = MiniGameGunBank.fromStructs(
      [entry(4), entry(1), entry(4), entry(2, { Gun_Model: '' }), entry(3, { Bullet: struct(unfinished) }), struct({})], {} as any, true
    );
    expect(banks.map((bank) => bank.bankID)).toEqual([4, 1]);
  });

  it("needs the aiming values for an enemy's bank", () => {
    const aim = { Sensing_Radius: 1, Horiz_Spread: 1, Vert_Spread: 1 };
    expect(MiniGameGunBank.fromStructs([entry(0), entry(1, aim)], {} as any, false).map((bank) => bank.bankID)).toEqual([1]);
  });
});

describe('changing a gun bank by script', () => {
  it('moves a running wait by the change in the time between shots', () => {
    const { bank } = bankFacing(0);
    Object.assign(bank, { proto_bullet: { rate_of_fire: 2 }, gunFireTimers: [1.5, 0, 0.2] });
    bank.setRateOfFire(1);
    expect(bank.gunFireTimers).toEqual([0.5, 0, 0]);
    bank.setRateOfFire(-1);
    expect(bank.proto_bullet.rate_of_fire).toBe(1);
  });

  it('puts the new gun on the same mount', async () => {
    const { bank, gun } = bankFacing(0);
    const mount = gun.parent!;
    const fresh = new Node();
    Object.assign(bank, { gunHooks: [undefined], dyingGunFlags: [false], gunFireTimers: [1], gunEventHandlers: [undefined], pendingFallbackFire: [false] });
    bank.addGun = async (at: Node) => { at.add(fresh); (bank.guns as any[]).push(fresh); bank.gunFireTimers.push(0); return true; };
    await bank.setGunModel('mgg_b');
    expect(bank.guns).toEqual([fresh]);
    expect(mount.children).toEqual([fresh]);
    expect(bank.gunFireTimers).toEqual([0]);
  });
});
