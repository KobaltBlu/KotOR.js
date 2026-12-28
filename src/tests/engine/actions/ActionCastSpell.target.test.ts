/**
 * A power goes to the one it was ordered on, not to whoever is being fought.
 * @jest-environment node
 */
import { expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TalentSpell: class {
      forbiditemmask = 0;
      requireitemmask = 0;
      constructor(public id: number){}
      inRange(){ return true; }
    },
  },
}));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));

import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { Vector3 } from '@math';
import { SPECIAL_ABILITY_CLASS } from '@engine/module/creature/specialAbilities';
import { ActionCastSpell } from '@engine/actions/ActionCastSpell';

it('casts on its own target during a fight with someone else', () => {
  const creature = (id: number): any => ({
    id, objectType: GameObjectType.GameObject | GameObjectType.Creature, position: new Vector3(id, 0, 0),
    isDead: () => false, setFacing: jest.fn(),
  });
  const ordered = creature(2);
  const fought = creature(3);
  const cast: any[] = [];
  const caster: any = {
    ...creature(1),
    isDebilitated: () => false, isPartyMember: () => true, perceptionList: [], getAIState: () => 0xffff,
    combatRound: {
      action: { actionType: CombatActionType.ATTACK, target: fought, spell: undefined },
      roundStarted: true, roundPaused: false, actionsBegun: 0, setSpellCastRound: jest.fn(),
    },
  };
  const action = new ActionCastSpell() as any;
  action.owner = caster;
  const values: Record<number, unknown> = { 0: 200, 4: 1, 5: ordered };
  action.getParameter = (i: number) => values[i] ?? 0;
  for(const part of ['applyHostileActivity', 'pauseCasterAndPartner', 'applyConjureAnim', 'faceCastTarget', 'failsForceItemMask']) action[part] = () => false;
  action.isCasterBlocked = () => false;
  action.isTargetInvalid = () => false;
  action.spellPauseMs = () => 0;
  action.startSpellInstance = (target: any, spell: any) => { cast.push([target, spell.id]); return true; };

  expect(action.update(0.1)).toBe(ActionStatus.IN_PROGRESS);
  expect(cast).toEqual([[ordered, 200]]);
});

it('a special ability uses up one of its uses and no Force points', () => {
  const caster: any = { effects: [], unreadySpell: jest.fn(() => true), statsService: { spendSpecialAbility: jest.fn(() => true) } };
  const action = new ActionCastSpell() as any;
  const values: Record<number, unknown> = { 0: 83, 1: SPECIAL_ABILITY_CLASS };
  action.getParameter = (i: number) => values[i] ?? 0;
  action.isEntangled = () => false;

  expect(action.finishConjuring(caster, { id: 83 })).toBe(true);
  expect(caster.statsService.spendSpecialAbility).toHaveBeenCalledWith(83);
  expect(caster.unreadySpell).not.toHaveBeenCalled();

  caster.statsService.spendSpecialAbility.mockReturnValue(false);
  action.forceSpent = false;
  expect(action.finishConjuring(caster, { id: 83 })).toBe(false);
});
