/**
 * Medpacs: 20 plus Treat Injury out of combat, a d20 in combat, and one walk
 * into range at most.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

let inRange = true;
const moves = jest.fn();
const healed: number[] = [];

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    ActionFactory: {
      ActionChangeFacingObject: class { setParameter(){} },
      ActionPlayAnimation: class { setParameter(){} },
    },
    GameEffectFactory: {
      EffectHeal: class { setCreator(){} setInt(_i: number, v: number){ healed.push(v); } },
      EffectVisualEffect: class { setCreator(){} setInt(){} },
    },
  },
}));
jest.mock('@core/utility/Dice', () => ({ Dice: { roll: () => 3 } }));
jest.mock('@engine/actions/useRange', () => ({ isInUseRange: () => inRange, queueMoveIntoUseRange: () => moves() }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));
jest.mock('@engine/module/guards/isItem', () => ({ isItem: () => true }));

import { ActionHeal } from '@engine/actions/ActionHeal';
import { ActionStatus } from '@core/enums/actions/ActionStatus';

function heal(combatState: boolean){
  const target = { effects: [] as unknown[], getHP: () => 1, getMaxHP: () => 50, addEffect: () => {} };
  const item = { getStackSize: () => 2, setStackSize: () => {} };
  const params: any[] = [target, item, 0, 1];
  const owner = {
    isDead: () => false, isDebilitated: () => false, setFacingObject: () => {}, getSkillLevel: () => 8,
    combatData: { combatState }, actionQueue: { addFront: () => {} }, getInventory: () => [item],
  };
  const action = new ActionHeal();
  Object.assign(action, {
    owner, getParameter: (i: number) => params[i], setParameter: (i: number, _t: unknown, v: unknown) => { params[i] = v; },
  });
  return action;
}

beforeEach(() => { inRange = true; healed.length = 0; moves.mockReset(); });

describe('ActionHeal', () => {
  it.each([[false, 28], [true, 11]])('in combat %s heals %i', (combat, amount) => {
    const action = heal(combat);
    action.update();
    expect(action.update()).toBe(ActionStatus.COMPLETE);
    expect(healed).toEqual([amount]);
  });

  it('walks up once, then heals a patient who has moved off again', () => {
    inRange = false;
    const action = heal(false);
    action.update();
    expect(moves).toHaveBeenCalledTimes(1);
    action.update();
    expect(action.update()).toBe(ActionStatus.COMPLETE);
    expect(moves).toHaveBeenCalledTimes(1);
    expect(healed).toEqual([28]);
  });
});
