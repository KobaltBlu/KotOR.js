/**
 * TSL powers that put a creature on another side for a while.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameKey: 'TSL' } }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { passesSpellKnownGate } from '@engine/combat/spellCastGates';
import { EffectFactionModifier } from '@engine/effects/EffectFactionModifier';
import { FactionManager } from '@engine/managers/FactionManager';
import { clearAllConfusion, confusionFitsTarget, droidConfusionFor } from '@engine/menu/confusionPowers';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
let globals: Record<string, number>;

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
  state.GameKey = GameEngineType.TSL;
  globals = { '000_Human_Conf_Active': 0, '000_Beast_Conf_Active': 0, '000_Droid_Conf_Active': 0 };
  state.GlobalVariableManager = {
    GetGlobalNumber: (name: string) => globals[name],
    SetGlobalNumber: jest.fn((name: string, value: number) => { globals[name] = value; }),
  };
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

  it('makes a door drop its orders but not a placeable', () => {
    const door = someone(1, { objectType: GameObjectType.Door });
    const crate = someone(1, { objectType: GameObjectType.Placeable });
    for(const it of [door, crate]) turn(it, 2);
    expect([door.factionId, crate.factionId]).toEqual([2, 2]);
    expect(door.clearAllActions).toHaveBeenCalledWith(true);
    expect(crate.clearAllActions).not.toHaveBeenCalled();
  });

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

describe('Confusion in the target menu', () => {
  const human: any = { getRace: () => 6, getSubRace: () => 0 };
  const beast: any = { getRace: () => 6, getSubRace: () => 2 };

  it('offers beast powers for beasts and the others for the rest', () => {
    for(const [spell, onHuman] of [[181, true], [200, true], [182, false], [184, false]] as [number, boolean][]){
      expect(confusionFitsTarget(spell, human)).toBe(onHuman);
      expect(confusionFitsTarget(spell, beast)).toBe(!onHuman);
    }
    expect(confusionFitsTarget(23, beast)).toBe(true);
  });

  it('hides a power while its victim is still confused, until the next module', () => {
    globals['000_Human_Conf_Active'] = 1;
    expect(confusionFitsTarget(200, human)).toBe(false);
    clearAllConfusion();
    expect(confusionFitsTarget(200, human)).toBe(true);
  });

  it('confuses droids through the best feat that is free', () => {
    const with_ = (...feats: number[]): any => ({ getHasFeat: (id: number) => feats.includes(id) });
    expect(droidConfusionFor(with_())).toBeUndefined();
    expect(droidConfusionFor(with_(234))).toEqual({ feat: 234, spell: 201 });
    expect(droidConfusionFor(with_(234, 235))).toEqual({ feat: 235, spell: 269 });
    globals['000_Droid_Conf_Active'] = 1;
    expect(droidConfusionFor(with_(234, 235))).toEqual({ feat: 234, spell: 201 });
    expect(droidConfusionFor(with_(235))).toBeUndefined();
  });

  it('whoever has the feat can cast its power without knowing it', () => {
    const with_ = (...feats: number[]): any => ({ getHasSpell: () => false, getHasFeat: (id: number) => feats.includes(id) });
    expect(passesSpellKnownGate(with_(235), 269)).toBe(true);
    expect(passesSpellKnownGate(with_(234), 201)).toBe(true);
    expect(passesSpellKnownGate(with_(234), 269)).toBe(false);
    expect(passesSpellKnownGate(with_(234, 235), 200)).toBe(false);
    state.GameKey = GameEngineType.KOTOR;
    expect(passesSpellKnownGate(with_(234, 235), 269)).toBe(false);
  });
});
