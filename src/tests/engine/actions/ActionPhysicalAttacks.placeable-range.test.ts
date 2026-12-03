/**
 * PhysicalAttacks measures and sights a door or placeable at its use point,
 * not its origin, so a melee attacker standing at the use point swings.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from "@math";

jest.mock('@engine/pathfinding/walk-line-clear', () => ({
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
    PartyManager: { party: [] as unknown[] },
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

jest.mock('@engine/combat/attack-range', () => ({
  desiredAttackRange: () => 2.0,
  maxAttackRange: () => 2.5,
  getAttackMoveArriveRange: () => 2.0,
  getCreaturePersonalSpace: () => 0.4,
  getPathPersonalSpace: () => 0.35,
  hasCombatLineOfSight: jest.fn(() => true),
}));

jest.mock('@engine/combat/combat-dueling', () => ({
  resolveDuelRoundFlags: () => ({
    choreographed: false,
    engaged: false,
    master: false,
    useDuelingAnim: false,
  }),
}));

jest.mock('@engine/combat/nearest-enemy', () => ({
  hasTargetBeenDetected: () => true,
}));

jest.mock('@engine/combat/initialize-new-attack-target', () => ({
  tryStuckLosRetarget: jest.fn(() => 'waiting'),
}));

jest.mock('@engine/combat/nearest-action-point', () => ({
  getNearestActionPoint: (_t: { position: Vector3 }, _from: Vector3) =>
    new Vector3(10, 0, 0),
}));

jest.mock('@engine/combat/combat-round-pause', () => ({
  resolveAttackPauseMs: () => 1500,
}));

jest.mock('@engine/combat/try-force-jump-approach', () => ({
  tryForceJumpApproach: jest.fn(() => false),
}));

jest.mock('@engine/combat/duel-debug', () => ({
  duelLog: () => {},
  duelWho: () => 'x',
}));

jest.mock('@engine/module/guards/isCreature', () => ({
  isCreature: (o: unknown) => !!(o as { __creature?: boolean })?.__creature,
}));

jest.mock('@engine/module/guards/isGameObject', () => ({
  isGameObject: (o: unknown) => !!o,
}));

jest.mock('@engine/module/guards/isPlaceable', () => ({
  isPlaceable: (o: unknown) => !!(o as { __placeable?: boolean })?.__placeable,
}));

jest.mock('@engine/module/guards/isDoor', () => ({
  isDoor: () => false,
}));

import { ActionPhysicalAttacks } from '@engine/actions/ActionPhysicalAttacks';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { hasCombatLineOfSight } from '@engine/combat/attack-range';

describe('ActionPhysicalAttacks against a placeable', () => {
  beforeEach(() => {
    queued.length = 0;
    (hasCombatLineOfSight as jest.Mock).mockReset();
    (hasCombatLineOfSight as jest.Mock).mockReturnValue(true);
  });

  function setup(placeable: boolean){
    const startCombatRound = jest.fn();
    const owner = {
      __creature: true,
      id: 1,
      position: new Vector3(7.9, 0, 0),
      area: { id: 1 },
      pathFindIgnoreObjectId: 0,
      pathFindApproachPersonalSpace: 0,
      isRangedEquipped: () => false,
      isDead: () => false,
      resetExcitedDuration: () => {},
      force: 0,
      speed: 0,
      combatRound: {
        action: { featId: 0 },
        roundPaused: false,
        roundStarted: false,
        startCombatRound,
        pauseRound: jest.fn(),
        calculateAttackDamage: jest.fn(),
        setAttackTarget: jest.fn(),
      },
      setFacing: jest.fn(),
      playSoundSet: jest.fn(),
      actionQueue: { addFront: (a: unknown) => { queued.unshift(a); } },
      getAppearance: () => ({ hitradius: 0.25, creperspace: 0.4, perspace: 0.35 }),
    };
    // Origin 3.6 m away (past max 2.5); the use point (10,0,0) is 2.1 m away.
    const target = {
      __creature: !placeable,
      __placeable: placeable,
      id: 2,
      position: new Vector3(11.5, 0, 0),
      area: { id: 1 },
      isDead: () => false,
      getAppearance: () => ({ hitradius: 0.25, creperspace: 0.4, perspace: 0.35 }),
    };
    const action = new ActionPhysicalAttacks();
    (action as any).owner = owner;
    action.setParameter(1, ActionParameterType.DWORD, target as any);
    (action as any).target = target;
    return { action, startCombatRound };
  }

  it('swings from the use point instead of re-queueing the approach', () => {
    const { action, startCombatRound } = setup(true);
    action.update(0);
    expect(queued.length).toBe(0);
    expect(startCombatRound).toHaveBeenCalled();
  });

  it('aims line of sight at the use point', () => {
    const { action } = setup(true);
    action.update(0);
    const to = (hasCombatLineOfSight as jest.Mock).mock.calls[0][3] as Vector3;
    expect([to.x, to.y]).toEqual([10, 0]);
  });

  it('still measures a creature at its origin', () => {
    const { action, startCombatRound } = setup(false);
    expect(action.update(0)).toBe(ActionStatus.COMPLETE);
    expect(queued.length).toBe(4);
    expect(startCombatRound).not.toHaveBeenCalled();
  });
});
