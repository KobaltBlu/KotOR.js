/**
 * Weapons follow a creature's combat state: lightsabers power down when combat
 * ends by any route, not only when the combat timer runs out.
 */
import { describe, expect, it, jest } from '@jest/globals';

import { CreatureCombatService } from '@engine/module/creature/CreatureCombatService';

function creature(inCombat: boolean, opts: { dead?: boolean; deadTemp?: boolean } = {}){
  return {
    combatData: { combatState: inCombat } as any,
    combatStateTimer: 0,
    combatStateReason: 0,
    combatRound: undefined as any,
    isDead: () => !!opts.dead,
    getDeadTemp: () => !!opts.deadTemp,
    weaponPowered: jest.fn(),
    isPartyMember: () => true,
  };
}

function setCombatState(host: any, active: boolean){
  CreatureCombatService.prototype.setCombatState.call({ host } as any, active);
}

describe('setCombatState powers weapons', () => {
  it('powers weapons down when combat ends', () => {
    const bastila = creature(true);
    setCombatState(bastila, false);
    expect(bastila.weaponPowered).toHaveBeenCalledWith(false);
    expect(bastila.combatData.combatState).toBe(false);
  });

  it('powers weapons up when combat starts', () => {
    const bastila = creature(false);
    setCombatState(bastila, true);
    expect(bastila.weaponPowered).toHaveBeenCalledWith(true);
  });

  it('leaves weapons alone when the state does not change', () => {
    const bastila = creature(false);
    setCombatState(bastila, false);
    expect(bastila.weaponPowered).not.toHaveBeenCalled();
  });

  it('leaves the dead and the knocked-out party member alone', () => {
    const dead = creature(true, { dead: true });
    const down = creature(true, { deadTemp: true });
    setCombatState(dead, false);
    setCombatState(down, false);
    expect(dead.weaponPowered).not.toHaveBeenCalled();
    expect(down.weaponPowered).not.toHaveBeenCalled();
  });
});
