/**
 * The path, model and sounds of a blaster bolt.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    group: { effects: { add: () => {} } },
    TwoDAManager: { datatables: new Map() },
    SWRuleSet: { forceShields: [] as unknown[] },
  },
}));
const loaded: string[] = [];
jest.mock('@engine/loaders', () => ({
  MDLLoader: { loader: { load: (name: string) => { loaded.push(name); return new Promise(() => {}); } } },
}));
jest.mock('@engine/odyssey', () => ({}));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({}));
jest.mock('@engine/render/gpu/GameModels', () => ({}));
jest.mock('@engine/combat/rangedImpactVfx', () => ({
  spawnWorldImpactVfx: jest.fn(),
  VFX_COM_BLASTER_IMPACT_GROUND: 4032,
}));

import { Vector3 } from '@math';
import { spawnCombatProjectile, VFX_COM_SHIELD_REFLECT } from '@engine/combat/CombatProjectile';
import { spawnWorldImpactVfx } from '@engine/combat/rangedImpactVfx';
import { AttackResult } from '@core/enums/combat/AttackResult';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { SWForceShield } from '@engine/rules/SWForceShield';
import { GameState } from '@engine/runtime/GameState';

const sounds: string[] = [];
const flashes = () => (spawnWorldImpactVfx as jest.Mock).mock.calls.map(c => c[0]);

function makeShooter(): any {
  return {
    position: new Vector3(0, 0, 0),
    model: { getNodeWorldPosition: (names: string[], out: Vector3) => {
      if(names.includes('rbullet')){ out.set(0, 0, 1); return true; }
      if(names.includes('impact')){ out.set(0, 0, 1.5); return true; }
      return false;
    } },
    equipment: { RIGHTHAND: { baseItem: { ammunitionType: 1 } } },
    audioEmitter: { setPosition: () => {}, playSoundFireAndForget: (name: string) => sounds.push(name) },
  };
}

function makeDefender(shield = 0, appearance = 0): any {
  return {
    appearance,
    position: new Vector3(10, 0, 0),
    model: { getNodeWorldPosition: (names: string[], out: Vector3) => {
      if(!names.includes('impact_bolt')) return false;
      out.set(10, 0, 1);
      return true;
    } },
    getEffect: (type: number) => type === GameEffectType.EffectForceShield && shield ? { getInt: () => shield } : undefined,
  };
}

function fire(result: AttackResult, defender: any, extra: Record<string, unknown> = {}): any {
  const bolt = spawnCombatProjectile(makeShooter(), {
    rangedAttack: true, weaponAttackType: 1, reaxnDelay: 200, attackResult: result, reactObject: defender,
    rangedTargetX: 0, rangedTargetY: 5, rangedTargetZ: 1, deflectedTravelMs: 100, ...extra,
  } as any) as any;
  bolt.modelPending = false;
  return bolt;
}

const at = (bolt: any) => bolt.getPosition().toArray().map((v: number) => Math.round(v * 100) / 100);

beforeEach(() => {
  loaded.length = 0;
  sounds.length = 0;
  (spawnWorldImpactVfx as jest.Mock).mockClear();
  (GameState as any).TwoDAManager.datatables.set('ammunitiontypes', { getByID: () => ({
    model0: 'w_laserfire_r', model1: 'w_lfire_pb_r1', shotsound0: 'shot0', shotsound1: 'shot1',
    impactsound0: 'hit0', impactsound1: 'hit1', muzzleflash: '****', shieldhit: '1',
  }) });
});

describe('bolt flight', () => {
  it('goes straight to its end point when it misses', () => {
    const bolt = fire(AttackResult.MISS, makeDefender());
    bolt.update(0.1);
    expect(at(bolt)).toEqual([0, 2.5, 1]);
    expect(bolt.secondLeg).toBeUndefined();
  });

  it('follows the body of a target it hits, or stops following one that is gone', () => {
    const target = makeDefender();
    const bolt = fire(AttackResult.HIT_SUCCESSFUL, target);
    bolt.update(0.1);
    expect(at(bolt)).toEqual([5, 0, 1.13]);
    target.position.set(10, 8, 0);
    bolt.update(0.05);
    expect(at(bolt)).toEqual([7.5, 6, 1.19]);
    target.destroyed = true;
    target.position.set(0, 0, 0);
    bolt.update(0.04);
    expect(at(bolt)[1]).toBeCloseTo(7.6);
  });

  it('goes to the defender and off to the end point when parried', () => {
    const bolt = fire(AttackResult.PARRIED, makeDefender());
    bolt.update(0.1);
    expect(at(bolt)).toEqual([5, 0, 1]);
    bolt.update(0.1);
    expect(at(bolt)).toEqual([10, 0, 1]);
    bolt.update(0.05);
    expect(at(bolt)).toEqual([5, 2.5, 1]);
    expect(flashes()).toEqual([4032]);
    bolt.update(0.05);
    expect(bolt.completed).toBe(true);
  });

  it('comes back to the shooter in the same time when returned', () => {
    const bolt = fire(AttackResult.DEFLECTED, makeDefender());
    bolt.update(0.2);
    expect(at(bolt)).toEqual([10, 0, 1]);
    bolt.update(0.1);
    expect(at(bolt)).toEqual([5, 0, 1.25]);
    bolt.update(0.09);
    expect(bolt.completed).toBe(false);
    bolt.update(0.02);
    expect(bolt.completed).toBe(true);
    expect(flashes()).toEqual([]);
  });

  it('turns with a flash at the body of a shielded creature with no radius of its own', () => {
    (GameState as any).SWRuleSet.forceShields = [undefined, SWForceShield.From2DA({ appearance_01: 60, radius_01: 2 })];
    const bolt = fire(AttackResult.REFLECTED, makeDefender(1, 5));
    bolt.update(0.16);
    expect(flashes()).toEqual([4032]);
    bolt.update(0.04);
    expect(at(bolt)).toEqual([10, 0, 1]);
    expect(flashes()).toEqual([4032, VFX_COM_SHIELD_REFLECT]);
  });

  it('turns at the shield radius listed for the creature and keeps the time it saved', () => {
    (GameState as any).SWRuleSet.forceShields = [undefined, SWForceShield.From2DA({ appearance_01: 60, radius_01: 2 })];
    const bolt = fire(AttackResult.REFLECTED, makeDefender(1, 60));
    bolt.update(0.17);
    expect(at(bolt)).toEqual([8.5, 0, 1]);
    expect(flashes()).toContain(VFX_COM_SHIELD_REFLECT);
    expect(Math.round(bolt.durationMs)).toBe(130);
  });
});

describe('bolt looks and sounds', () => {
  it('use the first set for an ordinary shot, every time', () => {
    for(let i = 0; i < 10; i++) fire(AttackResult.MISS, makeDefender());
    expect(new Set(loaded)).toEqual(new Set(['w_laserfire_r']));
    expect(new Set(sounds)).toEqual(new Set(['shot0']));
  });

  it('use the second set for a Power Blast', () => {
    const bolt = fire(AttackResult.HIT_SUCCESSFUL, makeDefender(), { projectileVariant: 1 });
    expect(loaded).toEqual(['w_lfire_pb_r1']);
    expect(sounds).toEqual(['shot1']);
    expect(bolt.impactSound).toBe('hit1');
  });
});

describe('the defender swings at a turned bolt', () => {
  const swings = (result: AttackResult, steps: number[]) => {
    const defender = makeDefender(1);
    defender.playBoltDeflection = jest.fn();
    const bolt = fire(result, defender);
    return steps.map((ms) => { bolt.update(ms / 1000); return defender.playBoltDeflection.mock.calls.length; });
  };

  it.each([AttackResult.PARRIED, AttackResult.DEFLECTED])('once, 110 ms before contact (result %s)', (result) => {
    expect(swings(result, [80, 15, 60, 60, 60])).toEqual([0, 1, 1, 1, 1]);
  });

  it('not when a shield turns it, nor when it hits', () => {
    expect(swings(AttackResult.REFLECTED, [150, 60])).toEqual([0, 0]);
    expect(swings(AttackResult.HIT_SUCCESSFUL, [150, 60])).toEqual([0, 0]);
  });
});
