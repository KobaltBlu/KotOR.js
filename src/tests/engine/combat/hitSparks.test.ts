/**
 * Sparks thrown off by a melee blow, both games.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockSpawn = jest.fn();
jest.mock('@engine/combat/rangedImpactVfx', () => ({ spawnWorldImpactVfx: (...args: unknown[]) => mockSpawn(...args) }));

import { hitSparkOrientation, playHitFlinch, playHitSparks, showHit } from '@engine/combat/hitSparks';
import { AttackResult } from '@core/enums/combat/AttackResult';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { Vector3 } from '@math';

const attacker: any = { position: new Vector3(0, 2, 0), context: 'ctx' };
const node = (x: number) => ({ getWorldPosition: (v: Vector3) => v.set(x, 0, 1) });

function target(objectType: number): any {
  return {
    objectType, model: {}, position: new Vector3(0, 0, 0), getFacing: () => 0,
    getModelNodeByName: (name: string) => ({ impact: node(1), lookathook: node(2) } as any)[name],
  };
}
const blow = (over: object): any => ({
  attackResult: AttackResult.HIT_SUCCESSFUL, weaponAttackType: 1, rangedAttack: false,
  reactObject: target(GameObjectType.Creature), ...over,
});
const shown = () => mockSpawn.mock.calls.map((c) => c[0]);

beforeEach(() => mockSpawn.mockClear());

describe('playHitSparks', () => {
  it('shows the weapon sparks at the impact node, others for bare hands', () => {
    playHitSparks(blow({}), attacker);
    playHitSparks(blow({ weaponAttackType: 7 }), attacker);
    expect(shown()).toEqual([4004, 4003]);
    expect((mockSpawn.mock.calls[0][1] as Vector3).toArray()).toEqual([1, 0, 1]);
    expect(mockSpawn.mock.calls[0][3]).toBeDefined();
  });

  it('shows two effects on a door and none on a placeable', () => {
    playHitSparks(blow({ reactObject: target(GameObjectType.Door) }), attacker);
    expect(shown()).toEqual([4003, 4011]);
    expect((mockSpawn.mock.calls[0][1] as Vector3).x).toBe(2);
    playHitSparks(blow({ reactObject: target(GameObjectType.Placeable) }), attacker);
    expect(mockSpawn).toHaveBeenCalledTimes(2);
  });

  it('leaves out shots, misses, parries and deflections', () => {
    playHitSparks(blow({ rangedAttack: true }), attacker);
    for(const attackResult of [AttackResult.MISS, AttackResult.PARRIED, AttackResult.DEFLECTED]){
      playHitSparks(blow({ attackResult }), attacker);
    }
    expect(mockSpawn).not.toHaveBeenCalled();
    playHitSparks(blow({ attackResult: AttackResult.CRITICAL_HIT }), attacker);
    playHitSparks(blow({ attackResult: AttackResult.AUTOMATIC_HIT }), attacker);
    expect(shown()).toEqual([4004, 4004]);
  });
});

describe('playHitFlinch', () => {
  const struck = (simple: boolean, debilitated = false) => ({
    objectType: GameObjectType.Creature, model: {}, isSimpleCreature: () => simple, isDebilitated: () => debilitated,
    playOverlayAnimation: jest.fn(),
  });
  const flinches = (creature: ReturnType<typeof struck>, over: object = {}) => {
    playHitFlinch(blow({ reactObject: creature, ...over }));
    return creature.playOverlayAnimation.mock.calls;
  };

  it('makes a beast or droid flinch from a landed blow', () => {
    expect(flinches(struck(true))).toEqual([[10302]]);
    expect(flinches(struck(true), { attackResult: AttackResult.CRITICAL_HIT })).toHaveLength(1);
  });

  it('leaves people, helpless targets, misses and shots alone', () => {
    expect(flinches(struck(false))).toHaveLength(0);
    expect(flinches(struck(true, true))).toHaveLength(0);
    expect(flinches(struck(true), { attackResult: AttackResult.MISS })).toHaveLength(0);
    expect(flinches(struck(true), { rangedAttack: true })).toHaveLength(0);
  });
});

describe('hitSparkOrientation', () => {
  const up = (from: Vector3) => new Vector3(0, 0, 1).applyQuaternion(hitSparkOrientation(from, new Vector3(), 0)).toArray();
  const [s, c] = [Math.sin(1), Math.cos(1)];
  const expectClose = (got: number[], want: number[]) => want.forEach((v, i) => expect(got[i]).toBeCloseTo(v));

  it('leans one radian over, turned with the side the blow came from', () => {
    expectClose(up(new Vector3(0, 2, 0)), [0, -s, c]);
    expectClose(up(new Vector3(2, 0, 0)), [-s, 0, c]);
    expectClose(up(new Vector3(-2, 0, 0)), [s, 0, c]);
  });
});

describe('showHit', () => {
  afterEach(() => setMultiplayerRole('single'));

  it('tells guests of blows that land and of no others', () => {
    const hit = jest.fn();
    setMultiplayerRole('host', { visuals: { hit } as any });
    showHit(blow({ attackResult: AttackResult.MISS }), attacker);
    showHit(blow({ rangedAttack: true }), attacker);
    expect(hit).not.toHaveBeenCalled();
    showHit(blow({ reactObject: target(GameObjectType.Door) }), attacker);
    expect(hit).toHaveBeenCalledTimes(1);
  });
});
