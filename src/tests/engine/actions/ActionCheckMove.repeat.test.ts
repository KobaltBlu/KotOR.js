/**
 * Move checks end only on arrival; until then they queue a short wait, a move
 * and themselves again.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from "@math";

const queued: unknown[] = [];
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
      ActionCheckMoveToObject: class {
        type = 0x02;
        parameters: { type: number; value: unknown }[] = [];
        groupId = -1;
        setParameter(i: number, type: number, value: unknown){
          this.parameters[i] = { type, value };
        }
      },
      ActionCheckMoveToPoint: class {
        type = 0x0a;
        parameters: { type: number; value: unknown }[] = [];
        groupId = -1;
        setParameter(i: number, type: number, value: unknown){
          this.parameters[i] = { type, value };
        }
      },
      ActionCheckMoveToPointRadius: class {
        type = 0x12;
        parameters: { type: number; value: unknown }[] = [];
        groupId = -1;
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
      return (p?.type === 3 && typeof p.value === 'number' ? { id: p.value } : p?.value) as T;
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
  findAwayVector: () => new Vector3(),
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

import {
  ActionCheckMoveToObject,
  ActionCheckMoveToPoint,
  ActionCheckMoveToPointRadius,
} from '@engine/actions/ActionCheckPath';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionType } from '@core/enums/actions/ActionType';
import { GameState } from '@engine/runtime/GameState';

type Queued = { type: number; parameters: { value: unknown }[] };

function walkerAt(x: number): any {
  return {
    __creature: true,
    id: 1,
    position: new Vector3(x, 0, 0),
    area: { id: 1, getNearestWalkablePoint: (p: Vector3) => p.clone() },
    isDead: () => false,
    isDebilitated: () => false,
    actionQueue: { addFront: (a: unknown) => { queued.unshift(a); } },
  };
}

/** x, y, z, area, target, run, range */
function pointCheck(check: any, owner: any, range = 0){
  check.owner = owner;
  [5, 0, 0].forEach((v, i) => check.setParameter(i, ActionParameterType.FLOAT, v));
  check.setParameter(3, ActionParameterType.DWORD, 1);
  check.setParameter(4, ActionParameterType.DWORD, 0x7f000000);
  check.setParameter(5, ActionParameterType.INT, 1);
  check.setParameter(6, ActionParameterType.FLOAT, range);
  return check;
}

describe('repeating move checks', () => {
  beforeEach(() => {
    queued.length = 0;
    (GameState.PartyManager as any).party = [];
    mockIsInUseRange.mockReset();
    mockIsInUseRange.mockReturnValue(false);
  });

  it('to a point: waits, moves and checks again', () => {
    expect(pointCheck(new ActionCheckMoveToPoint(), walkerAt(0)).update(0)).toBe(ActionStatus.COMPLETE);
    const [wait, move, again] = queued as Queued[];
    expect(wait.type).toBe(ActionType.ActionWait);
    expect(wait.parameters[0].value).toBe(0.3);
    expect(move.type).toBe(ActionType.ActionMoveToPoint);
    expect(move.parameters[5].value).toBe(1);
    expect(move.parameters[8].value).toBe(0);
    expect(again.type).toBe(ActionType.ActionCheckMoveToPoint);
    expect(again.parameters.map((p) => p.value)).toEqual([5, 0, 0, 1, 0x7f000000, 1, 0]);
  });

  it('to a point: ends within twice the creature\'s own space (0.7 m)', () => {
    pointCheck(new ActionCheckMoveToPoint(), walkerAt(4.35)).update(0);
    expect(queued.length).toBe(0);
    pointCheck(new ActionCheckMoveToPoint(), walkerAt(4.25)).update(0);
    expect(queued.length).toBe(3);
  });

  it('to a radius: ends within the range', () => {
    pointCheck(new ActionCheckMoveToPointRadius(), walkerAt(3), 2).update(0);
    expect(queued.length).toBe(0);
    pointCheck(new ActionCheckMoveToPointRadius(), walkerAt(2.9), 2).update(0);
    const [, move, again] = queued as Queued[];
    expect(move.parameters[6].value).toBe(2);
    expect(again.type).toBe(ActionType.ActionCheckMoveToPointRadius);
  });

  it('to an object: repeats until in use range, walking or running as asked', () => {
    const target = { id: 2, position: new Vector3(5, 0, 0), area: { id: 1 } };
    const check = new ActionCheckMoveToObject() as any;
    check.owner = walkerAt(0);
    check.setParameter(0, ActionParameterType.DWORD, target);
    check.setParameter(1, ActionParameterType.INT, 0);
    expect(check.update(0)).toBe(ActionStatus.COMPLETE);
    const [, move, again] = queued as Queued[];
    expect(move.parameters[5].value).toBe(0);
    expect(move.parameters[6].value).toBe(1.1);
    expect(again.type).toBe(ActionType.ActionCheckMoveToObject);

    queued.length = 0;
    mockIsInUseRange.mockReturnValue(true);
    expect(check.update(0)).toBe(ActionStatus.COMPLETE);
    expect(queued.length).toBe(0);
  });

  it('waits less for the creature the player controls', () => {
    const owner = walkerAt(0);
    (GameState.PartyManager as any).party = [owner];
    pointCheck(new ActionCheckMoveToPoint(), owner).update(0);
    expect((queued as Queued[])[0].parameters[0].value).toBe(0.1);
  });
});
