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

describe('a script switches the weapons', () => {
  const armed = () => {
    const saber = { setPowered: jest.fn() };
    const service: any = Object.create(CreatureCombatService.prototype);
    service.host = { getCombatAnimationWeaponType: () => 2, isSimpleCreature: () => false, equipment: { RIGHTHAND: saber } };
    return { saber, service };
  };

  it('turns them off, or on, at once or with a transition', () => {
    const { saber, service } = armed();
    service.overrideWeaponPower(true, false, false, true);
    expect(saber.setPowered).toHaveBeenLastCalledWith(false, false);
    service.overrideWeaponPower(true, true, true, true);
    expect(saber.setPowered).toHaveBeenLastCalledWith(true, true);
  });

  it('holds them against the game until the script lets go', () => {
    const { saber, service } = armed();
    service.overrideWeaponPower(true, false, false, true);
    service.weaponPowered(true);
    expect(saber.setPowered).toHaveBeenCalledTimes(1);
    service.overrideWeaponPower(false, true, false, true);
    expect(saber.setPowered).toHaveBeenCalledTimes(1);
    service.weaponPowered(true);
    expect(saber.setPowered).toHaveBeenLastCalledWith(true, true);
  });

  it('does not hold them in TSL', () => {
    const { saber, service } = armed();
    service.overrideWeaponPower(true, false, false, false);
    service.weaponPowered(true);
    expect(saber.setPowered).toHaveBeenLastCalledWith(true, true);
  });
});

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
