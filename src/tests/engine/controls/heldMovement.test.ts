/**
 * Holding a movement input cancels everything the character was told to do;
 * a tap leaves the orders alone.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const clearAllCombatActions = jest.fn();
jest.mock('@engine/combat/combatOrders', () => ({
  clearAllCombatActions: (c: any) => { clearAllCombatActions(c); c.clearAllActions(true); },
}));

import { hasCancellableOrders, tickHeldMovement } from '@engine/controls/heldMovement';
import { createPlayerCamRelativeState, setPlayerAxes } from '@engine/controls/playerCamRelativeControl';
import { ActionType } from '@core/enums/actions/ActionType';

const walk = () => ({ type: ActionType.ActionMoveToPoint, clearable: true });
const mine = () => ({ type: ActionType.ActionSetMine, clearable: true });
const medpac = () => ({ type: ActionType.ActionItemCastSpell, clearable: false });
const wait = () => ({ type: ActionType.ActionWait, clearable: true });

function creature(queue: any[], extra: Record<string, unknown> = {}){
  const c: any = {
    actionQueue: queue,
    playerControl: createPlayerCamRelativeState(),
    commandable: true,
    getCommadable(){ return this.commandable; },
    clearAllActions(){
      this.actionQueue = this.actionQueue.filter((a: any) => a.clearable === false);
      setPlayerAxes(this.playerControl, 0, 0, false);
    },
    ...extra,
  };
  setPlayerAxes(c.playerControl, 1, 0, false);
  return c;
}

describe('held movement against queued orders', () => {
  it('ignores a tap and keeps the orders', () => {
    const c = creature([walk(), mine()]);
    expect(tickHeldMovement(c, true, 0.1)).toBe(true);
    expect(tickHeldMovement(c, true, 0.1)).toBe(true);
    expect(tickHeldMovement(c, false, 0.1)).toBe(false);
    expect(c.actionQueue).toHaveLength(2);
    // The next press starts counting again.
    expect(tickHeldMovement(c, true, 0.2)).toBe(true);
    expect(c.actionQueue).toHaveLength(2);
  });

  it('cancels every order, not only the walk, and keeps moving', () => {
    const c = creature([walk(), mine()]);
    tickHeldMovement(c, true, 0.2);
    // The walk may already have moved the character on the frame it is cancelled.
    expect(tickHeldMovement(c, true, 0.2)).toBe(true);
    expect(c.actionQueue).toHaveLength(0);
    expect(tickHeldMovement(c, true, 0.01)).toBe(false);
    expect(c.playerControl.active).toBe(true);
    expect(c.playerControl.axisForward).toBe(1);
  });

  it('moves at once with nothing queued', () => {
    expect(tickHeldMovement(creature([]), true, 0.01)).toBe(false);
  });

  it('is not held up by actions that cannot be cleared', () => {
    const c = creature([medpac()]);
    expect(hasCancellableOrders(c)).toBe(false);
    expect(tickHeldMovement(c, true, 1)).toBe(false);
    expect(c.actionQueue).toHaveLength(1);
  });

  it('cancels a wait like any other order', () => {
    const c = creature([wait()]);
    expect(tickHeldMovement(c, true, 1)).toBe(true);
    expect(c.actionQueue).toHaveLength(0);
  });

  it('leaves a character that cannot be commanded to its orders', () => {
    const c = creature([walk()], { commandable: false });
    expect(tickHeldMovement(c, true, 5)).toBe(true);
    expect(c.actionQueue).toHaveLength(1);
  });

  it('drops scheduled attacks through the disengage path', () => {
    clearAllCombatActions.mockClear();
    const c = creature([], { combatRound: { scheduledActionList: [{}] } });
    expect(tickHeldMovement(c, true, 0.1)).toBe(true);
    tickHeldMovement(c, true, 0.3);
    expect(clearAllCombatActions).toHaveBeenCalledWith(c);
  });
});
