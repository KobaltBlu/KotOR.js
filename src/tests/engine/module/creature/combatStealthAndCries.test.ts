/**
 * Stealth ends with a fight and can't start in one; fights start with a shout.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { GameState } from '@engine/runtime/GameState';
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { Vector3 } from '@math';
import { CreatureCombatService } from '@engine/module/creature/CreatureCombatService';
import { ExcitedDurationRow } from '@engine/combat/combatEngagement';
import { EffectLimitMovementSpeed } from '@engine/effects/EffectLimitMovementSpeed';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { SSFType } from '@core/enums/resource/SSFType';

const mockFeedback = jest.fn();
GameState.FeedbackMessageManager = { SendFeedbackMessage: mockFeedback } as any;
GameState.GameEffectFactory = { EffectLimitMovementSpeed } as any;

function makeCreature(party: boolean, player?: any){
  const area = player?.area ?? {};
  const host: any = {
    area, position: new Vector3(), effects: [], activity: 2, stealthMode: false,
    combatData: { combatState: false }, combatStateTimer: 0, combatStateReason: 0, instantItemCooldownMs: 0,
    isDead: () => false, getDeadTemp: () => false, isPartyMember: () => party, isStealthCapable: () => true,
    weaponPowered: jest.fn(), playSoundSet: jest.fn(), getHasFeat: () => false,
  };
  host.addEffect = (effect: any) => { host.effects.push(effect); };
  host.removeEffect = (effect: any) => { host.effects.splice(host.effects.indexOf(effect), 1); };
  const service = new CreatureCombatService(host, { getCurrentPlayer: () => player ?? host } as any);
  host.setStealthMode = (on: boolean) => service.setStealthMode(on);
  host.setCombatState = (on: boolean, reason?: number) => service.setCombatState(on, reason);
  return { host, service };
}

describe('who can sneak', () => {
  it('needs the class skill, not a rank, and a device or a TSL power', () => {
    const { host, service } = makeCreature(true);
    let skill = true, cloaked = false;
    host.getSkillLevel = () => 0;
    host.getCanUseSkill = () => skill;
    host.statsService = { canAlwaysSneak: () => cloaked };
    expect(service.isStealthCapable()).toBe(false);
    host.equipment = { BELT: { baseItem: { itemType: 0x2c } } };
    expect(service.isStealthCapable()).toBe(true);
    skill = false;
    expect(service.isStealthCapable()).toBe(false);
    host.equipment = {};
    skill = cloaked = true;
    expect(service.isStealthCapable()).toBe(true);
  });
});

describe('stealth and combat', () => {
  beforeEach(() => mockFeedback.mockClear());

  it('slows to a walk without adding invisibility', () => {
    const { host, service } = makeCreature(true);
    expect(service.toggleStealthMode()).toBe(true);
    expect(host.effects.map((effect: any) => effect.type)).toEqual([GameEffectType.EffectLimitMovementSpeed]);
    expect(host.activity).toBe(3);
    service.setStealthMode(false);
    expect(host.effects).toEqual([]);
  });

  it('is refused in combat, with the reason, but can always be left', () => {
    const { host, service } = makeCreature(true);
    host.combatData.combatState = true;
    expect(service.toggleStealthMode()).toBe(false);
    expect(host.stealthMode).toBe(false);
    expect(mockFeedback).toHaveBeenCalledWith(0x3c);
    host.stealthMode = true;
    service.toggleStealthMode();
    expect(host.stealthMode).toBe(false);
  });

  it('ends when its owner is attacked, not when a fight is only nearby', () => {
    const { host, service } = makeCreature(true);
    service.setStealthMode(true);
    service.setCombatState(true, ExcitedDurationRow.SpellCast);
    service.updateCombatStateTimer(0.1);
    expect(host.stealthMode).toBe(true);
    service.setCombatState(true, ExcitedDurationRow.Damage);
    service.updateCombatStateTimer(0.1);
    expect(host.stealthMode).toBe(false);
  });
});

describe('battle cries', () => {
  let roll: ReturnType<typeof jest.spyOn>;
  const { host: player } = makeCreature(true);
  beforeEach(() => { roll = jest.spyOn(Math, 'random'); });
  afterEach(() => { roll.mockRestore(); });

  it('three foes in ten shout as they join a fight', () => {
    const { host, service } = makeCreature(false, player);
    roll.mockReturnValue(0.29);
    service.setCombatState(true, ExcitedDurationRow.Damage);
    expect(host.playSoundSet).toHaveBeenCalledWith(SSFType.BATTLE_CRY_2);
    service.setCombatState(true, ExcitedDurationRow.Damage);
    expect(host.playSoundSet).toHaveBeenCalledTimes(1);

    const quiet = makeCreature(false, player);
    roll.mockReturnValue(0.3);
    quiet.service.setCombatState(true, ExcitedDurationRow.Damage);
    expect(quiet.host.playSoundSet).not.toHaveBeenCalled();
  });

  it('a party member shouts on one attack in ten, never on joining', () => {
    const { host, service } = makeCreature(true, player);
    roll.mockReturnValue(0.09);
    service.setCombatState(true, ExcitedDurationRow.Damage);
    expect(host.playSoundSet).not.toHaveBeenCalled();
    service.onAttackStarted();
    expect(host.playSoundSet).toHaveBeenCalledWith(SSFType.BATTLE_CRY_1);
    roll.mockReturnValue(0.1);
    service.onAttackStarted();
    expect(host.playSoundSet).toHaveBeenCalledTimes(1);
  });

  it('nobody shouts beyond 30 metres of the player', () => {
    const { host, service } = makeCreature(false, player);
    host.position.x = 31;
    roll.mockReturnValue(0);
    service.setCombatState(true, ExcitedDurationRow.Damage);
    expect(host.playSoundSet).not.toHaveBeenCalled();
  });
});

describe('free look', () => {
  const enterFight = (party: boolean, mode: EngineMode) => {
    GameState.Mode = mode;
    const { service } = makeCreature(party);
    const set = jest.spyOn(EngineModeController, 'SetEngineMode').mockImplementation(() => {});
    service.setCombatState(true, ExcitedDurationRow.Damage);
    service.setCombatState(true, ExcitedDurationRow.Damage);
    const calls = set.mock.calls.map(([to]) => to);
    set.mockRestore();
    GameState.Mode = EngineMode.INGAME;
    return calls;
  };

  it('ends once when a party member gets into a fight', () => {
    expect(enterFight(true, EngineMode.FREELOOK)).toEqual([EngineMode.INGAME]);
    expect(enterFight(false, EngineMode.FREELOOK)).toEqual([]);
    expect(enterFight(true, EngineMode.INGAME)).toEqual([]);
  });
});
