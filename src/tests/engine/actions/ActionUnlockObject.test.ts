/**
 * ActionUnlockObject — clear unlock anim on complete (no sticky unlockdr).
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const startMs = jest.fn();
const stopFor = jest.fn();
const addFront = jest.fn();
const playAnimInstances: Array<{ params: Record<number, unknown> }> = [];

jest.mock('@engine/render/odyssey', () => ({
  OdysseyModel3D: class {},
  OdysseyObject3D: class {},
  OdysseyLight3D: class {},
}));

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: {
      getCurrentPlayer: () => mockOwner,
    },
    GuiTimingBarManager: { startMs: (...a: unknown[]) => startMs(...a), stopFor: (...a: unknown[]) => stopFor(...a) },
    ActionFactory: {
      ActionPlayAnimation: class {
        params: Record<number, unknown> = {};
        setParameter(i: number, _t: unknown, v: unknown) { this.params[i] = v; }
      },
    },
    GameEffectFactory: { EffectSkillIncrease: class {} },
    GameEventFactory: { EventSignalEvent: class {
      setCaller() {}
      setObject() {}
      setDay() {}
      setTime() {}
      eventType = 0;
    }},
    module: { timeManager: { pauseDay: 0, pauseTime: 0 }, addEvent: jest.fn() },
    SWRuleSet: { racialTypeCount: 1 },
    infiniteUses: true,
  },
}));

jest.mock('@engine/actions/use-range', () => ({
  queueMoveIntoUseRange: () => false,
}));

jest.mock('@engine/module/guards/isCreature', () => ({
  isCreature: (o: unknown) => !!(o as { __creature?: boolean })?.__creature,
}));
jest.mock('@engine/module/guards/isDoor', () => ({
  isDoor: (o: unknown) => !!(o as { __door?: boolean })?.__door,
}));
jest.mock('@engine/module/guards/isPlaceable', () => ({
  isPlaceable: () => false,
}));

jest.mock('@core/utility/BitWise', () => ({
  BitWise: {
    InstanceOfObject: (v: unknown) => typeof v === 'object' && v != null,
    InstanceOf: () => true,
  },
}));

import { ActionUnlockObject } from '@engine/actions/ActionUnlockObject';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';

let mockOwner: any;
let mockDoor: any;

describe('ActionUnlockObject unlock animation', () => {
  beforeEach(() => {
    startMs.mockClear();
    stopFor.mockClear();
    addFront.mockClear();
    playAnimInstances.length = 0;
    mockOwner = {
      __creature: true,
      force: 1,
      speed: 1,
      isSimpleCreature: () => false,
      playSoundSet: jest.fn(),
      setFacingObject: jest.fn(),
      setAnimationState: jest.fn(),
      actionQueue: { addFront },
      removeItem: jest.fn(),
    };
    mockDoor = {
      __door: true,
      audioEmitter: { playSound: jest.fn() },
      attemptUnlock: jest.fn(() => true),
    };
  });

  function makeAction() {
    const action = new ActionUnlockObject();
    action.setOwner(mockOwner);
    (action as any).getParameter = (i: number) => (i === 0 ? mockDoor : undefined);
    return action;
  }

  it('queues timed PlayAnimation once then clears IDLE on complete', () => {
    addFront.mockImplementation((a: any) => { playAnimInstances.push(a); });
    const action = makeAction();

    expect(action.update(0)).toBe(ActionStatus.IN_PROGRESS);
    expect(addFront).toHaveBeenCalledTimes(1);
    expect(playAnimInstances[0].params[0]).toBe(ModuleCreatureAnimState.UNLOCK_DOOR);
    expect(playAnimInstances[0].params[2]).toBe(1.5);

    expect(action.update(0)).toBe(ActionStatus.COMPLETE);
    expect(mockDoor.attemptUnlock).toHaveBeenCalledWith(mockOwner);
    expect(mockOwner.setAnimationState).toHaveBeenCalledWith(ModuleCreatureAnimState.IDLE);
    expect(stopFor).toHaveBeenCalledWith(mockOwner);
  });
});

describe('ActionUnlockObject on a door unlocking itself', () => {
  function makeSelfDoor(over: Record<string, unknown> = {}) {
    const door: any = {
      __door: true,
      locked: true,
      keyRequired: false,
      audioEmitter: { playSound: jest.fn() },
      playSoundSet: jest.fn(),
      isLocked() { return this.locked; },
      unlock: jest.fn(function(this: any){ this.locked = false; }),
      openDoor: jest.fn(),
      attemptUnlock: jest.fn(() => false),
      ...over,
    };
    const action = new ActionUnlockObject();
    action.setOwner(door);
    (action as any).getParameter = (i: number) => (i === 0 ? door : undefined);
    return { door, action };
  }

  it('unlocks and opens without a Security roll, whatever the lock DC', () => {
    const { door, action } = makeSelfDoor({ openLockDC: 100 });
    expect(action.update(0)).toBe(ActionStatus.COMPLETE);
    expect(door.unlock).toHaveBeenCalledWith(door);
    expect(door.openDoor).toHaveBeenCalledWith(door);
    expect(door.attemptUnlock).not.toHaveBeenCalled();
    expect(door.locked).toBe(false);
  });

  it('stays locked when the lock needs a key', () => {
    const { door, action } = makeSelfDoor({ keyRequired: true });
    expect(action.update(0)).toBe(ActionStatus.FAILED);
    expect(door.unlock).not.toHaveBeenCalled();
    expect(door.openDoor).not.toHaveBeenCalled();
  });

  it('cannot unlock a different object', () => {
    const { door, action } = makeSelfDoor();
    const other = { __door: true, locked: true, isLocked: () => true, unlock: jest.fn(), openDoor: jest.fn() };
    (action as any).getParameter = (i: number) => (i === 0 ? other : undefined);
    expect(action.update(0)).toBe(ActionStatus.FAILED);
    expect(other.unlock).not.toHaveBeenCalled();
    expect(door.unlock).not.toHaveBeenCalled();
  });
});
