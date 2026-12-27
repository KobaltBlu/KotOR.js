/**
 * How near a creature goes to use or attack something. TSL ignores the size of
 * creatures; locked doors marked for precise use are worked on from the use
 * point itself, unless someone or something is in the way there.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameKey: 'KOTOR' } }));
jest.mock('@engine/combat/nearestActionPoint', () => ({ getNearestActionPoint: () => new Vector3(1, 0, 0) }));
jest.mock('@engine/pathfinding/safeWalkPoint', () => ({ isSafeWalkPoint: jest.fn() }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => o?.kind === 'creature' }));
jest.mock('@engine/module/guards/isDoor', () => ({ isDoor: (o: any) => o?.kind === 'door' }));
jest.mock('@engine/module/guards/isPlaceable', () => ({ isPlaceable: (o: any) => o?.kind === 'placeable' }));
jest.mock('@engine/module/guards/isTrigger', () => ({ isTrigger: () => false }));

import { ActionType } from '@core/enums/actions/ActionType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { getUseRange } from '@engine/actions/useRange';
import { desiredAttackRange, maxAttackRange } from '@engine/combat/attackRange';
import { isSafeWalkPoint } from '@engine/pathfinding/safeWalkPoint';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
const safe = isSafeWalkPoint as unknown as jest.Mock;

const creature = (space: number, extra: Record<string, unknown> = {}): any => ({
  kind: 'creature', position: new Vector3(), actionQueue: [],
  getAppearance: () => ({ creperspace: space, perspace: 0.3, hitradius: 0.25 }), ...extra,
});
const door = (locked: boolean): any => ({
  kind: 'door', position: new Vector3(), isLocked: () => locked, getDoorAppearance: () => ({ preciseuse: true }),
});

beforeEach(() => {
  state.GameKey = GameEngineType.KOTOR;
  safe.mockReset();
  safe.mockReturnValue(true);
});

describe('using a creature', () => {
  it('goes by the size of both in K1 and by one distance in TSL', () => {
    expect(getUseRange(creature(0.5), creature(2)).range).toBeCloseTo(2.8);
    state.GameKey = GameEngineType.TSL;
    expect(getUseRange(creature(0.5), creature(2)).range).toBeCloseTo(1.4);
  });

  it('goes by the attack while closing in on it in K1', () => {
    const target = creature(2);
    const attacker = creature(0.5, { attackApproach: { target, range: 1 } });
    expect(getUseRange(attacker, target).range).toBeCloseTo(1.3);
    expect(getUseRange(attacker, creature(2)).range).toBeCloseTo(2.8);
  });
});

describe('using a door', () => {
  it('means standing on the use point when it is locked and the point is free', () => {
    expect(getUseRange(creature(0.5), door(true)).range).toBeCloseTo(0.1);
    expect(getUseRange(creature(0.5), door(false)).range).toBeCloseTo(1.05);
    safe.mockReturnValue(false);
    expect(getUseRange(creature(0.5), door(true)).range).toBeCloseTo(1.05);
  });

  it('keeps to the attack range while attacking it', () => {
    const target = door(true);
    const range = desiredAttackRange(creature(0.5), target);
    expect(range).toBeCloseTo(0.6);
    expect(getUseRange(creature(0.5, { attackApproach: { target, range } }), target).range).toBeCloseTo(0.6);
  });

  it('is done from a metre away when a lightsaber cuts it in TSL', () => {
    const cutter = creature(0.5, { actionQueue: [{ type: ActionType.ActionDoorSaber }] });
    expect(getUseRange(cutter, door(true)).range).toBeCloseTo(0.1);
    state.GameKey = GameEngineType.TSL;
    expect(getUseRange(cutter, door(true)).range).toBeCloseTo(1);
  });
});

describe('attack range in TSL', () => {
  beforeEach(() => { state.GameKey = GameEngineType.TSL; });

  it('is the same for every pair of duelists', () => {
    expect(desiredAttackRange(creature(0.5), creature(2), true)).toBeCloseTo(1.4);
    expect(maxAttackRange(creature(0.5), creature(2), true)).toBeCloseTo(1.5);
    expect(maxAttackRange(creature(0.5), creature(2), false)).toBeCloseTo(2.6);
  });

  it('grows with Awareness for a ranged weapon', () => {
    const shooter = creature(0.5, {
      equipment: { RIGHTHAND: { isRangedWeapon: () => true, getBaseItem: () => ({ maxAttackRange: 28 }) } },
      getSkillLevel: () => 6,
    });
    expect(maxAttackRange(shooter, creature(0.5))).toBe(34);
    expect(maxAttackRange(shooter, creature(0.5), false, true)).toBe(20);
    state.GameKey = GameEngineType.KOTOR;
    expect(maxAttackRange(shooter, creature(0.5))).toBe(28);
  });
});
