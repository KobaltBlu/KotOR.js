/**
 * TSL powers that put a creature on another side for a while.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameKey: 'TSL' } }));

import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EffectFactionModifier } from '@engine/effects/EffectFactionModifier';
import { FactionManager } from '@engine/managers/FactionManager';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;

function faction(id: number): any {
  return {
    id, members: [] as any[],
    addMember(who: any){ if(!this.members.includes(who)) this.members.push(who); },
    removeMember(who: any){ this.members = this.members.filter((m: any) => m !== who); },
  };
}

function someone(side: number, extra: Record<string, unknown> = {}): any {
  const who = {
    objectType: GameObjectType.Creature, effects: [], factionId: side, faction: FactionManager.factions.get(side),
    getIsPC: () => false, isDead: () => false, getDeadTemp: () => false,
    clearAllActions: jest.fn(), clearVisibleList: jest.fn(),
    ...extra,
  } as any;
  who.faction.addMember(who);
  return who;
}

function turn(who: any, side: number, spell = 200): EffectFactionModifier {
  const effect = new EffectFactionModifier();
  effect.setInt(0, side);
  effect.setSpellId(spell);
  effect.setAttachedObject(who);
  effect.onApply();
  if(effect.applied) who.effects.push(effect);
  return effect;
}

beforeEach(() => {
  FactionManager.factions = new Map([0, 1, 2, 5].map((id) => [id, faction(id)])) as any;
  state.FactionManager = FactionManager;
  state.GlobalVariableManager = { SetGlobalNumber: jest.fn() };
});

describe('EffectFactionModifier', () => {
  it('puts the target on the other side and back again', () => {
    const who = someone(1);
    const effect = turn(who, 2);
    expect([who.factionId, who.faction.id, who.changedSides]).toEqual([2, 2, true]);
    expect((FactionManager.factions.get(1) as any).members).toEqual([]);
    expect((FactionManager.factions.get(2) as any).members).toEqual([who]);
    expect(who.clearAllActions).toHaveBeenCalledWith(true);
    expect(who.clearVisibleList).toHaveBeenCalledTimes(1);

    effect.onRemove();
    expect([who.factionId, who.faction.id, who.changedSides]).toEqual([1, 1, false]);
    expect((FactionManager.factions.get(2) as any).members).toEqual([]);
    expect(who.clearVisibleList).toHaveBeenCalledTimes(2);
  });

  it.each([[184, '000_Beast_Conf_Active'], [200, '000_Human_Conf_Active'], [269, '000_Droid_Conf_Active']])(
    'lets power %i be used again when it ends', (spell, flag) => {
      turn(someone(1), 2, spell).onRemove();
      expect(state.GlobalVariableManager.SetGlobalNumber).toHaveBeenCalledWith(flag, 0);
    },
  );

  it('leaves the player and unknown sides alone', () => {
    const player = someone(1, { getIsPC: () => true });
    expect(turn(player, 2).applied).toBeFalsy();
    expect(player.factionId).toBe(1);
    const who = someone(1);
    expect(turn(who, 0).applied).toBeFalsy();
    expect(turn(who, 99).applied).toBeFalsy();
    expect(who.factionId).toBe(1);
  });

  it('remembers the first side through a save', () => {
    const who = someone(2);
    const effect = new EffectFactionModifier();
    effect.setInt(0, 2);
    effect.setInt(1, 1);
    effect.setAttachedObject(who);
    who.effects.push(effect);
    effect.onApply();
    expect(who.clearAllActions).not.toHaveBeenCalled();
    expect(who.changedSides).toBe(true);
    effect.onRemove();
    expect(who.factionId).toBe(1);
  });
});
