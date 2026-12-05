/**
 * Disengage (BTN_CLEARALL) forgets the old target so it is not re-attacked.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/combat/combat-engagement', () => ({ setClientCombatMode: jest.fn() }));
jest.mock('@engine/gui', () => ({ asExtentInt: (n: number) => n, truncDiv: (a: number, b: number) => Math.trunc(a / b) }));
jest.mock('@gpu/scene/Camera', () => ({ Camera: class {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));

import { clearAllCombatActions } from '@engine/games/ingame-overlay-utils';
import { setClientCombatMode } from '@engine/combat/combat-engagement';

function makePC(){
  const foe = { id: 2 };
  const pc: any = {
    id: 1,
    clearAllActions: jest.fn(),
    combatRound: { attackTarget: foe, clearActions: jest.fn() },
    combatData: {
      lastAttackTarget: foe,
      lastAttemptedAttackTarget: foe,
      lastSpellTarget: foe,
      lastAttemptedSpellTarget: foe,
      combatState: true,
    },
    setCombatMode: jest.fn(),
  };
  return pc;
}

describe('clearAllCombatActions (Disengage)', () => {
  it('clears the queue, the round schedule and every remembered target', () => {
    const pc = makePC();
    clearAllCombatActions(pc);
    expect(setClientCombatMode).toHaveBeenCalledWith(pc, false);
    expect(pc.clearAllActions).toHaveBeenCalledWith(true);
    expect(pc.combatRound.clearActions).toHaveBeenCalled();
    expect(pc.combatRound.attackTarget).toBeUndefined();
    expect(pc.combatRound.disengaged).toBe(true);
    expect(pc.combatData.lastAttackTarget).toBeUndefined();
    expect(pc.combatData.lastAttemptedAttackTarget).toBeUndefined();
    expect(pc.combatData.lastSpellTarget).toBeUndefined();
    expect(pc.combatData.lastAttemptedSpellTarget).toBeUndefined();
  });

  it('ignores a missing player', () => {
    expect(() => clearAllCombatActions(undefined)).not.toThrow();
  });
});
