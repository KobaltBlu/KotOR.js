/**
 * PhysicalAttacks approach queue: CheckMove + Facing + Move.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from "@math";

jest.mock('@engine/pathfinding/walkLineClear', () => ({
  WalkLineHitCode: { Fail: 0, Ok: 1, NonWalk: -1, DetailedBlock: -2, Creature: -3 },
  hasWalkLineClear: jest.fn(() => ({
    ok: true,
    code: 1,
    clearPoint: new Vector3(),
    clearT: 1,
  })),
}));

jest.mock('@engine/combat/CombatRound', () => ({
  CombatRound: { ROUND_LENGTH: 3000 },
}));

const queued: unknown[] = [];

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: { party: [] as any[] },
    ActionFactory: {
      ActionPhysicalAttacks: class {
        parameters: { type: number; value: unknown }[] = [];
        isUserAction = false;
        setParameter(i: number, type: number, value: unknown){
          this.parameters[i] = { type, value };
        }
      },
      ActionMoveToPoint: class {
        type = 0x01;
        parameters: { type: number; value: unknown }[] = [];
        setParameter(i: number, type: number, value: unknown){
          this.parameters[i] = { type, value };
        }
      },
      ActionCheckMoveToObjectRadius: class {
        type = 0x11;
        parameters: { type: number; value: unknown }[] = [];
        setParameter(i: number, type: number, value: unknown){
          this.parameters[i] = { type, value };
        }
      },
      ActionChangeFacingObject: class {
        type = 0x13;
        parameters: { type: number; value: unknown }[] = [];
        setParameter(i: number, type: number, value: unknown){
          this.parameters[i] = { type, value };
        }
      },
    },
  },
}));

jest.mock('@engine/actions/Action', () => ({
  Action: class {
    parameters: { type: number; value: unknown }[] = [];
    owner: unknown;
    target: unknown;
    groupId = -1;
    isUserAction = false;
    setParameter(i: number, type: number, value: unknown){
      this.parameters[i] = { type, value };
    }
    getParameter<T>(i: number): T {
      return this.parameters[i]?.value as T;
    }
  },
}));

jest.mock('@engine/combat/attackRange', () => ({
  desiredAttackRange: () => 2.0,
  maxAttackRange: () => 2.5,
  getAttackMoveArriveRange: () => 2.0,
  getCreaturePersonalSpace: () => 0.4,
  getPathPersonalSpace: () => 0.35,
  hasCombatLineOfSight: jest.fn(() => true),
}));

jest.mock('@engine/combat/combatDueling', () => ({
  resolveDuelRoundFlags: () => ({
    choreographed: false,
    engaged: false,
    master: false,
    useDuelingAnim: false,
  }),
}));

jest.mock('@engine/combat/nearestEnemy', () => ({
  hasTargetBeenDetected: () => true,
}));

jest.mock('@engine/combat/newAttackTarget', () => ({
  tryStuckLosRetarget: jest.fn(() => 'waiting'),
}));

jest.mock('@engine/combat/nearestActionPoint', () => ({
  getNearestActionPoint: (_t: { position: Vector3 }, _from: Vector3) =>
    new Vector3(10, 0, 0),
}));

jest.mock('@engine/combat/combatRoundPause', () => ({
  resolveAttackPauseMs: () => 1500,
}));

jest.mock('@engine/combat/forceJumpApproach', () => ({
  tryForceJumpApproach: jest.fn((..._args: any[]) => false),
}));

jest.mock('@engine/combat/duelDebug', () => ({
  duelLog: () => {},
  duelWho: () => 'x',
}));

jest.mock('@engine/module/guards/isCreature', () => ({
  isCreature: (o: unknown) => !!(o as { __creature?: boolean })?.__creature,
}));

jest.mock('@engine/module/guards/isGameObject', () => ({
  isGameObject: (o: unknown) => !!o,
}));

import { ActionPhysicalAttacks } from '@engine/actions/ActionPhysicalAttacks';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { hasCombatLineOfSight } from '@engine/combat/attackRange';
import { ActionType } from '@core/enums/actions/ActionType';
import { tryForceJumpApproach } from '@engine/combat/forceJumpApproach';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import {
  CreatureLocoState,
  getCreatureLocoState,
  tryWakePausedCreatureLoco,
} from '@engine/pathfinding/creatureLoco';
import type { Creature } from '@engine/module/creature/Creature';

describe('ActionPhysicalAttacks approach queue', () => {
  beforeEach(() => {
    queued.length = 0;
    (hasCombatLineOfSight as jest.Mock<(...args: any[]) => any>).mockReturnValue(true);
    (tryForceJumpApproach as jest.Mock<(...args: any[]) => any>).mockReset();
    (tryForceJumpApproach as jest.Mock<(...args: any[]) => any>).mockReturnValue(false);
    (hasCombatLineOfSight as jest.Mock<(...args: any[]) => any>).mockImplementation(() => true);
  });

  function makeOwner(pos: Vector3){
    return {
      __creature: true,
      id: 1,
      position: pos,
      area: { id: 1 },
      pathFindIgnoreObjectId: 0,
      pathFindApproachPersonalSpace: 0,
      isRangedEquipped: () => false,
      isDead: () => false,
      resetExcitedDuration: () => {},
      force: 0,
      speed: 0,
      combatRound: undefined as any,
      combatData: {},
      actionQueue: {
        addFront: (a: unknown) => { queued.unshift(a); },
      },
      getAppearance: () => ({ hitradius: 0.25, creperspace: 0.4, perspace: 0.35 }),
    };
  }

  function makeTarget(pos: Vector3){
    return {
      __creature: true,
      id: 2,
      position: pos,
      area: { id: 1 },
      isDead: () => false,
      getAppearance: () => ({ hitradius: 0.25, creperspace: 0.4, perspace: 0.35 }),
    };
  }

  it('queues Move → Facing → CheckMove → PhysicalAttacks when too far', () => {
    const owner = makeOwner(new Vector3(0, 0, 0));
    const target = makeTarget(new Vector3(10, 0, 0));
    const action = new ActionPhysicalAttacks();
    (action as any).owner = owner;
    action.setParameter(1, ActionParameterType.DWORD, target as any);
    (action as any).target = target;

    const status = action.update(0);

    expect(status).toBe(ActionStatus.COMPLETE);
    expect(queued.length).toBe(4);
    expect((queued[0] as { type?: number }).type).toBe(ActionType.ActionMoveToPoint);
    expect((queued[1] as { type?: number }).type).toBe(ActionType.ActionChangeFacingObject);
    expect((queued[2] as { type?: number }).type).toBe(ActionType.ActionCheckMoveToObjectRadius);
    // requeued PhysicalAttacks has no type set on mock — check param copy
    expect((queued[3] as { parameters: Array<{ value?: unknown }> }).parameters[1]?.value).toBe(target);

    const check = queued[2] as { parameters: { value: unknown }[] };
    expect(check.parameters[0].value).toBe(2);
    expect(check.parameters[1].value).toBe(1);
    expect(check.parameters[2].value).toBe(2.0);
    expect(check.parameters[3].value).toBe(2.5);

    expect(owner.pathFindIgnoreObjectId).toBe(2);
    expect(owner.pathFindApproachPersonalSpace).toBeCloseTo(1.6, 5);

    const move = queued[0] as { parameters: { value: unknown }[] };
    expect(move.parameters[0].value).toBe(10);
    expect(move.parameters[4].value).toBe(2);
    expect(move.parameters[6].value).toBe(2.0);
    // No move timeout, so a blocked approach never jumps or teleports.
    expect(move.parameters[8].value).toBe(0);
  });

  it('front-queued MoveToPoint wakes a paused creature and carries plot dest params', () => {
    const owner = makeOwner(new Vector3(76.74, 83.28, 0));
    const target = makeTarget(new Vector3(80.324, 73.008, 0));
    const action = new ActionPhysicalAttacks();
    (action as any).owner = owner;
    action.setParameter(1, ActionParameterType.DWORD, target as any);
    (action as any).target = target;

    expect(action.update(0)).toBe(ActionStatus.COMPLETE);
    const move = queued[0] as {
      type?: number;
      parameters: { type: number; value: unknown }[];
    };
    expect(move.type).toBe(ActionType.ActionMoveToPoint);
    // Dest comes from getNearestActionPoint mock (10,0,0); live target id in param 4.
    expect(move.parameters[0].value).toBe(10);
    expect(move.parameters[1].value).toBe(0);
    expect(move.parameters[4].value).toBe(2);

    // Prior completed move leaves Paused; head MoveToPoint must wake PathWalk.
    const creature = {
      creatureLocoState: CreatureLocoState.Paused,
    } as unknown as Creature;
    expect(tryWakePausedCreatureLoco(creature, move.type)).toBe(true);
    expect(getCreatureLocoState(creature)).toBe(CreatureLocoState.PathWalk);
  });

  it('backoff queues only Move + PhysicalAttacks (no Check/Facing)', () => {
    // dist 0.5 → deep inside desired²−0.2
    const owner = makeOwner(new Vector3(0, 0, 0));
    const target = makeTarget(new Vector3(0.5, 0, 0));
    const action = new ActionPhysicalAttacks();
    (action as any).owner = owner;
    action.setParameter(1, ActionParameterType.DWORD, target as any);
    (action as any).target = target;

    const status = action.update(0);

    expect(status).toBe(ActionStatus.COMPLETE);
    expect(queued.length).toBe(2);
    expect((queued[0] as { type?: number }).type).toBe(ActionType.ActionMoveToPoint);
    const move = queued[0] as { parameters: { value: unknown }[] };
    expect(move.parameters[4].value).toBe(0x7f000000);
    expect(move.parameters[6].value).toBe(0);
    expect(move.parameters[8].value).toBe(0);
  });

  it('queues approach when in range but no LOS', () => {
    (hasCombatLineOfSight as jest.Mock<(...args: any[]) => any>).mockReturnValue(false);
    const owner = makeOwner(new Vector3(0, 0, 0));
    const target = makeTarget(new Vector3(2.0, 0, 0)); // within max 2.5
    const action = new ActionPhysicalAttacks();
    (action as any).owner = owner;
    action.setParameter(1, ActionParameterType.DWORD, target as any);
    (action as any).target = target;

    const status = action.update(0);

    expect(status).toBe(ActionStatus.COMPLETE);
    expect(queued.length).toBe(4);
    expect((queued[0] as { type?: number }).type).toBe(ActionType.ActionMoveToPoint);
  });

  it('Force Jump success skips MoveTo and stamps feat into param 6', () => {
    (tryForceJumpApproach as jest.Mock<(...args: any[]) => any>).mockImplementation(
      (_a: unknown, _t: unknown, out: { featId: number }) => {
        out.featId = CombatFeatType.FORCE_JUMP_MASTERY;
        return true;
      }
    );
    const startCombatRound = jest.fn<(...args: any[]) => any>();
    const calculateAttackDamage = jest.fn();
    const pauseRound = jest.fn();
    const owner = makeOwner(new Vector3(0, 0, 0));
    (owner as any).equipment = { RIGHTHAND: { id: 3 } };
    (owner as any).combatRound = {
      action: { featId: 0 },
      roundPaused: false,
      roundStarted: true,
      startCombatRound,
      calculateAttackDamage,
      pauseRound,
      newAttackTarget: undefined,
      setAttackTarget: jest.fn(),
    };
    (owner as any).setFacing = jest.fn();
    (owner as any).playSoundSet = jest.fn();
    (owner as any).getFeat = (id: number) => ({ id });
    const target = makeTarget(new Vector3(15, 0, 0));
    const action = new ActionPhysicalAttacks();
    (action as any).owner = owner;
    action.setParameter(1, ActionParameterType.DWORD, target as any);
    action.setParameter(6, ActionParameterType.INT, 0);
    (action as any).target = target;

    const status = action.update(0);

    expect(queued.length).toBe(0);
    expect(action.getParameter<number>(6)).toBe(CombatFeatType.FORCE_JUMP_MASTERY);
    expect((owner as any).combatRound.action.featId).toBe(CombatFeatType.FORCE_JUMP_MASTERY);
    expect((owner as any).combatRound.action.feat.id).toBe(CombatFeatType.FORCE_JUMP_MASTERY);
    expect(startCombatRound).toHaveBeenCalled();
    expect(status).toBe(ActionStatus.COMPLETE);
  });
  it('Force Jump tries an uncapped line of sight when the capped one fails', () => {
    (hasCombatLineOfSight as jest.Mock<(...args: any[]) => any>).mockImplementation(
      (_a: unknown, _b: unknown, range?: number) => range !== undefined && range > 10
    );
    (tryForceJumpApproach as jest.Mock<(...args: any[]) => any>).mockImplementation(
      (_a: unknown, _t: unknown, out: { featId: number }) => {
        out.featId = CombatFeatType.FORCE_JUMP;
        return true;
      }
    );
    const owner = makeOwner(new Vector3(0, 0, 0));
    (owner as any).equipment = { RIGHTHAND: { id: 3 } };
    (owner as any).getHasFeat = (id: number) => id === CombatFeatType.FORCE_JUMP;
    (owner as any).combatRound = {
      action: { featId: 0 },
      roundPaused: false,
      roundStarted: true,
      startCombatRound: jest.fn(),
      calculateAttackDamage: jest.fn(),
      pauseRound: jest.fn(),
      newAttackTarget: undefined,
      setAttackTarget: jest.fn(),
    };
    (owner as any).setFacing = jest.fn();
    (owner as any).playSoundSet = jest.fn();
    (owner as any).getFeat = (id: number) => ({ id });
    const target = makeTarget(new Vector3(15, 0, 0));
    const action = new ActionPhysicalAttacks();
    (action as any).owner = owner;
    action.setParameter(1, ActionParameterType.DWORD, target as any);
    action.setParameter(6, ActionParameterType.INT, 0);
    (action as any).target = target;

    action.update(0);

    expect(tryForceJumpApproach).toHaveBeenCalled();
    expect(queued.length).toBe(0);
  });

  it('without the Force Jump feat a long-range LOS miss walks instead', () => {
    (hasCombatLineOfSight as jest.Mock<(...args: any[]) => any>).mockImplementation(
      (_a: unknown, _b: unknown, range?: number) => range !== undefined && range > 10
    );
    const owner = makeOwner(new Vector3(0, 0, 0));
    (owner as any).getHasFeat = () => false;
    (owner as any).getFeat = (id: number) => ({ id });
    const target = makeTarget(new Vector3(15, 0, 0));
    const action = new ActionPhysicalAttacks();
    (action as any).owner = owner;
    action.setParameter(1, ActionParameterType.DWORD, target as any);
    action.setParameter(6, ActionParameterType.INT, 0);
    (action as any).target = target;

    action.update(0);

    expect(tryForceJumpApproach).not.toHaveBeenCalled();
    expect(queued.length).toBeGreaterThan(0);
  });
});
