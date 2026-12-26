/**
 * Running away: the checks keep going until the range is reached. Each round
 * queues a short wait, a move to an open spot and the check again.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from "@math";

const mockObjects: Record<number, any> = {};
const mockAway = jest.fn((..._args: any[]) => new Vector3(-7, 0, 0));
const mockIsInUseRange = jest.fn((..._args: any[]) => false);
const mockGetUseRange = jest.fn(() => ({
  ok: true,
  point: new Vector3(5, 0, 0),
  range: 1.1,
}));

jest.mock('@engine/render/odyssey', () => ({
  OdysseyModel3D: class {},
  OdysseyObject3D: class {},
  OdysseyLight3D: class {},
}));

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: { party: [] as unknown[] },
    ActionFactory: {
      ActionCheckMoveAwayFromObject: class {
        type = 0x03;
        parameters: { type: number; value: unknown }[] = [];
        setParameter(i: number, type: number, value: unknown){
          this.parameters[i] = { type, value };
        }
      },
      ActionCheckMoveAwayFromLocation: class {
        type = 0x2c;
        parameters: { type: number; value: unknown }[] = [];
        setParameter(i: number, type: number, value: unknown){
          this.parameters[i] = { type, value };
        }
      },
      ActionWait: class {
        type = 0x1e;
        parameters: { type: number; value: unknown }[] = [];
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
    },
  },
}));

jest.mock('@engine/actions/Action', () => ({
  Action: class {
    type = -1;
    parameters: { type: number; value: unknown }[] = [];
    owner: unknown;
    groupId = -1;
    setParameter(i: number, type: number, value: unknown){
      this.parameters[i] = { type, value };
    }
    // An object id reads back as the object it belongs to.
    getParameter<T>(i: number): T {
      const p = this.parameters[i];
      return (p?.type === 3 && typeof p.value === 'number' ? mockObjects[p.value] : p?.value) as T;
    }
  },
}));

jest.mock('@engine/actions/useRange', () => ({
  isInUseRange: (...args: unknown[]) => mockIsInUseRange(...(args as Parameters<typeof mockIsInUseRange>)),
  getUseRange: (...args: unknown[]) => mockGetUseRange(...(args as Parameters<typeof mockGetUseRange>)),
}));

jest.mock('@engine/combat/attackRange', () => ({
  getPathPersonalSpace: () => 0.35,
}));

jest.mock('@engine/pathfinding/interAreaPath', () => ({
  advanceInterAreaWaypoint: () => {},
  beginInterAreaPath: () => false,
  excludeFailedInterAreaPortal: () => {},
  tryUseInterAreaTransition: () => false,
}));

jest.mock('@engine/pathfinding/awayVector', () => ({
  findAwayVector: (...args: unknown[]) => mockAway(...args),
}));

jest.mock('@engine/pathfinding/pathReachability', () => ({
  canPathToPoint: () => true,
}));

jest.mock('@engine/module/guards/isCreature', () => ({
  isCreature: (o: unknown) => !!(o as { __creature?: boolean })?.__creature,
}));

jest.mock('@engine/module/guards/isGameObject', () => ({
  isGameObject: (o: unknown) => !!o,
}));

import { ActionCheckMoveAwayFromLocation, ActionCheckMoveAwayFromObject } from '@engine/actions/ActionCheckPath';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { GameState } from '@engine/runtime/GameState';

const { DWORD, INT, FLOAT } = ActionParameterType;
const THREAT = 77;

function runner(x: number): any {
  const actionQueue: any[] = [];
  (actionQueue as any).addFront = (action: unknown) => { actionQueue.unshift(action); };
  const area = { id: 1, getNearestWalkablePoint: (p: Vector3) => p };
  return { __creature: true, id: 5, position: new Vector3(x, 0, 0), area, actionQueue, isDead: () => false, isDebilitated: () => false };
}

function fromObject(owner: any, run: number, range: number, tries: number){
  const check: any = new ActionCheckMoveAwayFromObject();
  check.owner = owner;
  check.setParameter(0, DWORD, THREAT);
  check.setParameter(1, INT, run);
  check.setParameter(2, FLOAT, range);
  check.setParameter(3, INT, tries);
  return check;
}

const values = (action: any) => action.parameters.map((p: any) => p?.value);

beforeEach(() => {
  mockAway.mockClear();
  (GameState as any).PartyManager.party = [];
  mockObjects[THREAT] = { id: THREAT, position: new Vector3(3, 0, 0), area: undefined };
});

describe('running away from an object', () => {
  it('waits, moves and checks again with one try less', () => {
    const owner = runner(0);
    expect(fromObject(owner, 1, 10, 10).update()).toBe(ActionStatus.COMPLETE);
    const [wait, move, check] = owner.actionQueue;
    expect(owner.actionQueue).toHaveLength(3);
    expect([wait.type, move.type, check.type]).toEqual([0x1e, 0x01, 0x03]);
    expect(values(wait)[0]).toBeCloseTo(0.3);
    expect(values(move)[0]).toBe(-7);
    expect(values(move)[5]).toBe(1);
    expect(values(check)).toEqual([THREAT, 1, 10, 9]);
    expect(mockAway.mock.calls[0][2]).toBe(10);
  });

  it('walks when the order does not say run', () => {
    const owner = runner(0);
    fromObject(owner, 0, 10, 10).update();
    expect(values(owner.actionQueue[1])[5]).toBe(0);
  });

  it('the character in control waits less', () => {
    const owner = runner(0);
    (GameState as any).PartyManager.party = [owner];
    fromObject(owner, 1, 10, 10).update();
    expect(values(owner.actionQueue[0])[0]).toBeCloseTo(0.1);
  });

  it('is done once out of range, out of tries, or with a range of nothing', () => {
    for(const [x, range, tries] of [[-8, 10, 10], [0, 10, 0], [0, 0, 10]]){
      const owner = runner(x);
      expect(fromObject(owner, 1, range, tries).update()).toBe(ActionStatus.COMPLETE);
      expect(owner.actionQueue).toHaveLength(0);
    }
  });

  it('drops older orders to run from the same object', () => {
    const owner = runner(0);
    const older = fromObject(owner, 0, 40, 10);
    const other = fromObject(owner, 0, 40, 10);
    other.setParameter(0, DWORD, 78);
    owner.actionQueue.push(older, other);
    fromObject(owner, 1, 10, 10).update();
    expect(owner.actionQueue).not.toContain(older);
    expect(owner.actionQueue).toContain(other);
  });
});

describe('running away from a place', () => {
  it('keeps checking without using up its tries', () => {
    const owner = runner(0);
    const check: any = new ActionCheckMoveAwayFromLocation();
    check.owner = owner;
    [3, 0, 0].forEach((v, i) => check.setParameter(i, FLOAT, v));
    check.setParameter(3, INT, 1);
    check.setParameter(4, FLOAT, 10);
    check.setParameter(5, INT, 10);
    check.update();
    expect(owner.actionQueue.map((a: any) => a.type)).toEqual([0x1e, 0x01, 0x2c]);
    expect(values(owner.actionQueue[1])[5]).toBe(1);
    expect(values(owner.actionQueue[2])).toEqual([3, 0, 0, 1, 10, 10]);
  });
});
