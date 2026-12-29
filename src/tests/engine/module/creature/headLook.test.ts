/**
 * How a head follows what it looks at, and how it lets go.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { Matrix4, Vector3 } from '@math';
import { CreatureAnimationService } from '@engine/module/creature/CreatureAnimationService';
import { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';
import { GameState } from '@engine/runtime/GameState';

const DEG = Math.PI / 180;

/** A creature at the origin facing north (+Y), its head level with everyone's eyes. */
function watcher(){
  const model: any = Object.create(GpuOdysseyModel.prototype);
  const hturn = {
    rotation: { x: 0, z: 0 }, userData: {}, matrixWorld: new Matrix4(),
    getWorldPosition: (out: Vector3) => out.set(0, 0, 1.7),
  };
  Object.defineProperty(model, 'hturn_g', { value: hturn });
  model.setHeadLook = () => {};
  model.onNodesPosed = () => {};
  const host: any = {
    model, position: new Vector3(), rotation: { z: 0 }, lookAtPosition: new Vector3(),
    headTrackingEnabled: true, headTrackingAngle: 0, headTrackingPitch: 0,
    headMaxHorizontalAngle: 30 * DEG, headMaxVerticalAngle: 15 * DEG,
  };
  const service = new CreatureAnimationService(host);
  return { host, service, frames: (count: number, delta = 0.05) => {
    for(let i = 0; i < count; i++){ service.updateHeadTracking(delta); }
  } };
}

function person(x: number, y: number): any {
  return {
    position: new Vector3(x, y, 0), isDead: () => false,
    getReticleNode: () => ({ getWorldPosition: (out: Vector3) => out.set(x, y, 1.7) }),
  };
}

beforeEach(() => { (GameState as any).GameKey = GameEngineType.KOTOR; });

describe('a head looking at someone', () => {
  it('covers a fifth of what is left in a twentieth of a second', () => {
    const { host, service, frames } = watcher();
    service.lookAt(person(-Math.sin(20 * DEG) * 3, Math.cos(20 * DEG) * 3));
    frames(1);
    expect(host.headTrackingAngle / DEG).toBeCloseTo(4);
    frames(1);
    expect(host.headTrackingAngle / DEG).toBeCloseTo(7.2);
  });

  it('turns as far as it can toward someone further round', () => {
    const { host, service, frames } = watcher();
    service.lookAt(person(-3, 0));
    frames(1, 0.25);
    expect(host.headTrackingAngle / DEG).toBeCloseTo(30);
    host.headMaxHorizontalAngle = Math.PI;
    host.lookAtObject = person(-3, -3);
    frames(1, 0.25);
    expect(host.headTrackingAngle / DEG).toBeCloseTo(89);
  });

  it('stops once they are out of range', () => {
    const { host, service, frames } = watcher();
    const other = person(0, 7);
    service.lookAt(other, 8);
    frames(1);
    expect(host.lookAtObject).toBe(other);
    other.position.y = 8.1;
    frames(1);
    expect(host.lookAtObject).toBeUndefined();
  });

  it.each([
    [GameEngineType.KOTOR, false],
    [GameEngineType.TSL, true],
  ])('game %s: a look at someone too far away keeps the last one: %s', (game, keeps) => {
    (GameState as any).GameKey = game;
    const { host, service } = watcher();
    const near = person(0, 3);
    service.lookAt(near);
    service.lookAt(person(0, 11));
    expect(host.lookAtObject).toBe(keeps ? near : undefined);
  });

  it.each([
    [GameEngineType.KOTOR, [0, 0]],
    [GameEngineType.TSL, [15, 0]],
  ])('game %s: lets go of a 30 degree turn', (game, angles) => {
    (GameState as any).GameKey = game;
    const { host, service, frames } = watcher();
    service.lookAt(person(-3, 0));
    frames(1, 0.25);
    service.lookAt(undefined);
    const seen = angles.map(() => { frames(1, 0.125); return host.headTrackingAngle / DEG; });
    seen.forEach((angle, i) => expect(angle).toBeCloseTo(angles[i]));
  });
});
