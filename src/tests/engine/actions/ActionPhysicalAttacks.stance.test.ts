/**
 * TSL turrets attack from where they stand, companions told to hold their
 * position do not chase, and a bare-handed feat is a plain attack.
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
    GameKey: 'TSL',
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
  tryForceJumpApproach: jest.fn(() => false),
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

jest.mock('@engine/module/guards/isPlaceable', () => ({
  isPlaceable: (o: unknown) => !!(o as { __placeable?: boolean })?.__placeable,
}));

jest.mock('@engine/module/guards/isDoor', () => ({
  isDoor: () => false,
}));

import { ActionPhysicalAttacks } from '@engine/actions/ActionPhysicalAttacks';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import { hasCombatLineOfSight } from '@engine/combat/attackRange';

/** Maximum range is 2.5 m. */
function setup(distance: number, o: any = {}){
  const calculateAttackDamage = jest.fn();
  const action: any = { featId: 0, target: undefined };
  action.setFeat = (feat: any) => { action.feat = feat; action.featId = feat?.id ?? -1; };
  if(o.feat) action.setFeat({ id: o.feat });
  const owner: any = {
    __creature: true,
    id: 1,
    position: new Vector3(distance, 0, 0),
    area: { id: 1 },
    aiStyle: o.aiStyle ?? 0,
    equipment: { RIGHTHAND: o.weapon },
    getTag: () => o.tag ?? 'attacker',
    getHasFeat: () => false,
    isRangedEquipped: () => true,
    isDead: () => false,
    resetExcitedDuration: () => {},
    combatData: {} as any,
    combatRound: {
      action,
      roundPaused: false,
      roundStarted: true,
      startCombatRound: jest.fn(),
      pauseRound: jest.fn(),
      calculateAttackDamage,
    },
    setFacing: jest.fn(),
    playSoundSet: jest.fn(),
    actionQueue: { addFront: (a: unknown) => { queued.unshift(a); } },
    getAppearance: () => ({ rundist: o.rundist ?? 5.4 }),
  };
  const target = { __creature: true, id: 2, position: new Vector3(0, 0, 0), area: { id: 1 }, isDead: () => false };
  const attack = new ActionPhysicalAttacks() as any;
  attack.owner = owner;
  attack.setParameter(1, ActionParameterType.DWORD, target);
  return { attack, owner, action, calculateAttackDamage };
}

describe('ActionPhysicalAttacks stance', () => {
  beforeEach(() => {
    queued.length = 0;
    (GameState as any).GameKey = GameEngineType.TSL;
    (GameState.PartyManager as any).party = [];
    (hasCombatLineOfSight as jest.Mock).mockReset();
    (hasCombatLineOfSight as jest.Mock).mockReturnValue(true);
  });

  it('leaves a turret where it is and swings only in range', () => {
    const far = setup(6, { rundist: 0 });
    far.attack.update(0);
    expect(queued.length).toBe(0);
    expect(far.calculateAttackDamage).not.toHaveBeenCalled();

    const near = setup(2, { rundist: 0 });
    near.attack.update(0);
    expect(near.calculateAttackDamage).toHaveBeenCalled();
    expect(near.owner.combatData.lastAttemptedAttackTarget).toBe(near.attack.target);
  });

  it('still sends a K1 turret to its target', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    setup(6, { rundist: 0 }).attack.update(0);
    expect(queued.length).toBe(4);
  });

  it('gives TSL attacks 0.1 m more reach', () => {
    const tsl = setup(2.55);
    tsl.attack.update(0);
    expect(tsl.calculateAttackDamage).toHaveBeenCalled();
    (GameState as any).GameKey = GameEngineType.KOTOR;
    const k1 = setup(2.55);
    k1.attack.update(0);
    expect(k1.calculateAttackDamage).not.toHaveBeenCalled();
  });

  it('has a stationary companion turn and wait instead of chasing', () => {
    setup(6, { aiStyle: 12 }).attack.update(0);
    expect(queued.map((a: any) => a.type)).toEqual([0x13, undefined]);
  });

  it('chases when the player controls the stationary companion', () => {
    const c = setup(6, { aiStyle: 12 });
    (GameState.PartyManager as any).party = [c.owner];
    c.attack.update(0);
    expect(queued.length).toBe(4);
  });

  it('drops a bare-handed feat but keeps the swings it bought', () => {
    const c = setup(2, { feat: CombatFeatType.FLURRY });
    c.attack.update(0);
    expect(c.owner.combatRound.startCombatRound.mock.calls[0][3]).toBe(CombatFeatType.FLURRY);
    expect(c.action.feat).toBeUndefined();

    const armed = setup(2, { feat: CombatFeatType.FLURRY, weapon: {} });
    armed.attack.update(0);
    expect(armed.action.feat?.id).toBe(CombatFeatType.FLURRY);
  });
});
