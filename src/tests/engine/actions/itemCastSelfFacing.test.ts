/**
 * Using an item on yourself (medpac, stim, energy shield) keeps the user's
 * facing: they just play the use animation. A target on top of the user has
 * no direction, so the face-toward step is skipped. Using the item on someone
 * else still turns the user toward them.
 * @jest-environment node
 */
import { describe, expect, it, jest, beforeEach } from '@jest/globals';

const objects = new Map<number, any>();
const state: any = {
  GameKey: 'KOTOR',
  GameObjectManager: {
    GetClientObjectById: (id: number) => objects.get(id),
    GetObjectById: (id: number) => objects.get(id),
  },
  TalentSpell: class {
    id: number;
    hostilesetting = 0;
    forcehostile = 0;
    range = 'L';
    constructor(id: number){ this.id = id; }
    inRange(){ return true; }
    getCastRange(){ return 30; }
    getCastTime(){ return 1500; }
  },
  FeedbackMessageManager: { SendFeedbackMessage: () => {} },
};

jest.mock('@engine/runtime/GameState', () => ({ GameState: state }));
jest.mock('@engine/combat', () => ({ SpellCastInstance: class {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => o?.kind === 'creature' }));

import { Vector3 } from '@math';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionItemCastSpell } from '@engine/actions/ActionItemCastSpell';
import { ActionChangeFacingPoint } from '@engine/actions/ActionChangeFacingPoint';
import { canFaceToward, FACE_TOWARD_MIN_DIST_SQ } from '@engine/module/facingMinDistance';

/** Medical item type (medpacs). */
const ITEM_TYPE_MEDICAL = 0x19;

function creature(id: number, x: number, y: number): any {
  const c: any = {
    kind: 'creature',
    id,
    position: new Vector3(x, y, 0),
    force: 0,
    speed: 0,
    classes: [],
    combatData: {},
    spellTargetPosition: new Vector3(),
    actionQueue: { addFront: jest.fn() },
    isDead: () => false,
    getAppearance: () => ({ creperspace: 0.6 }),
    isDebilitated: () => false,
    getDeadTemp: () => false,
    activityManager: jest.fn(),
    setCombatState: jest.fn(),
    setAnimationState: jest.fn(),
    getAnimationLength: () => 0,
    setFacing: jest.fn(),
    setFacingObject: jest.fn(),
    combatRound: {
      roundPaused: true,
      roundStarted: false,
      action: undefined,
    },
  };
  objects.set(id, c);
  return c;
}

function medpac(id: number): any {
  const item = { id, baseItem: { itemType: ITEM_TYPE_MEDICAL }, getTag: () => 'g_i_medeqpmnt01' };
  objects.set(id, item);
  return item;
}

function itemCast(user: any, targetId: number, pos: Vector3, itemId: number): ActionItemCastSpell {
  const action = new ActionItemCastSpell();
  action.owner = user;
  action.setParameter(0, ActionParameterType.DWORD, targetId);
  action.setParameter(1, ActionParameterType.DWORD, 0);
  action.setParameter(2, ActionParameterType.FLOAT, pos.x);
  action.setParameter(3, ActionParameterType.FLOAT, pos.y);
  action.setParameter(4, ActionParameterType.FLOAT, pos.z);
  action.setParameter(5, ActionParameterType.INT, 1);
  action.setParameter(10, ActionParameterType.DWORD, itemId);
  action.setParameter(12, ActionParameterType.INT, 0);
  return action;
}

beforeEach(() => objects.clear());

describe('canFaceToward', () => {
  it('rejects a point on top of the creature', () => {
    expect(canFaceToward(3, 4, 3, 4)).toBe(false);
    const nudge = Math.sqrt(FACE_TOWARD_MIN_DIST_SQ) * 0.5;
    expect(canFaceToward(3, 4, 3 + nudge, 4)).toBe(false);
  });

  it('accepts any real offset, ignoring height', () => {
    expect(canFaceToward(0, 0, 1, 0)).toBe(true);
    expect(canFaceToward(0, 0, 0, -0.01)).toBe(true);
  });
});

describe('item cast facing', () => {
  it('using a medpac on yourself does not turn you', () => {
    const user = creature(1, 10, 20);
    medpac(100);
    const action = itemCast(user, user.id, user.position.clone(), 100);

    expect(action.update(0.016)).toBe(ActionStatus.IN_PROGRESS);
    expect(action.update(0.016)).toBe(ActionStatus.IN_PROGRESS);

    expect(user.setFacingObject).not.toHaveBeenCalled();
    expect(user.setFacing).not.toHaveBeenCalled();
  });

  it('a self location cast (no object target) does not turn you', () => {
    const user = creature(1, 10, 20);
    medpac(100);
    const action = itemCast(user, 0x7f000000, user.position.clone(), 100);

    action.update(0.016);

    expect(user.setFacingObject).not.toHaveBeenCalled();
    expect(user.setFacing).not.toHaveBeenCalled();
  });

  it('using a medpac on a party member turns you toward them', () => {
    const user = creature(1, 10, 20);
    const ally = creature(2, 12, 20);
    medpac(100);
    const action = itemCast(user, ally.id, ally.position.clone(), 100);

    action.update(0.016);

    expect(user.setFacingObject).toHaveBeenCalledWith(ally);
  });
});

describe('ActionChangeFacingPoint', () => {
  it('keeps facing when the point is the creature itself', () => {
    const user = creature(1, 5, 5);
    const action = new ActionChangeFacingPoint();
    action.owner = user;
    action.setParameter(0, ActionParameterType.FLOAT, 5);
    action.setParameter(1, ActionParameterType.FLOAT, 5);
    action.setParameter(2, ActionParameterType.FLOAT, 0);

    expect(action.update(0)).toBe(ActionStatus.COMPLETE);
    expect(user.setFacing).not.toHaveBeenCalled();
  });

  it('turns toward a point elsewhere', () => {
    const user = creature(1, 5, 5);
    const action = new ActionChangeFacingPoint();
    action.owner = user;
    action.setParameter(0, ActionParameterType.FLOAT, 6);
    action.setParameter(1, ActionParameterType.FLOAT, 5);
    action.setParameter(2, ActionParameterType.FLOAT, 0);

    expect(action.update(0)).toBe(ActionStatus.COMPLETE);
    expect(user.setFacing).toHaveBeenCalledTimes(1);
  });
});
