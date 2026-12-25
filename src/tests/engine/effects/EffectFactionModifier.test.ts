/**
 * Confusion (TSL): the victim fights for another faction until the effect
 * ends, and only one human, beast and droid can be confused at a time.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.creature }));
jest.mock('@engine/module/guards/isDoor', () => ({ isDoor: () => false }));
jest.mock('@engine/module/guards/isPlaceable', () => ({ isPlaceable: () => false }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { EffectFactionModifier } from '@engine/effects/EffectFactionModifier';
import { clearAllConfusion, confusionFitsTarget, droidConfusionFor } from '@engine/menu/confusionPowers';
import { passesSpellKnownGate } from '@engine/combat/spellCastGates';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
let globals: Record<string, number>;

function trooper(over: any = {}): any {
  return {
    creature: true, isPC: 0, faction: { id: 1 }, factionId: 1,
    isDead: () => false, getHP: () => 40, clearAllActions: jest.fn(), clearVisibleList: jest.fn(), ...over,
  };
}
function confuse(target: any, faction = 2, spell = 200, own?: number){
  const effect = new EffectFactionModifier();
  effect.setInt(0, faction);
  if(own !== undefined) effect.setInt(1, own);
  effect.setSpellId(spell);
  effect.setAttachedObject(target);
  effect.onApply();
  return effect;
}

beforeEach(() => {
  globals = { '000_Human_Conf_Active': 0, '000_Beast_Conf_Active': 0, '000_Droid_Conf_Active': 0 };
  Object.assign(state, {
    GameKey: GameEngineType.TSL,
    GlobalVariableManager: {
      GetGlobalNumber: (n: string) => globals[n],
      SetGlobalNumber: (n: string, v: number) => { globals[n] = v; },
    },
    FactionManager: {
      factions: new Map([[1, { id: 1 }], [2, { id: 2 }]]),
      AddCreatureToFaction: jest.fn(), RemoveCreatureFromFaction: jest.fn(),
    },
  });
});

describe('EffectFactionModifier', () => {
  it('switches sides, then switches back and frees the power', () => {
    const target = trooper();
    const effect = confuse(target);
    globals['000_Human_Conf_Active'] = 1;
    expect(target.factionId).toBe(2);
    expect(target.clearAllActions).toHaveBeenCalledWith(true);
    expect(target.clearVisibleList).toHaveBeenCalledTimes(1);
    effect.onRemove();
    expect(target.factionId).toBe(1);
    expect(globals['000_Human_Conf_Active']).toBe(0);
  });

  it('does nothing to the player or for a faction that does not exist', () => {
    const player = trooper({ isPC: 1 });
    expect(confuse(player).applied).toBeFalsy();
    expect(player.factionId).toBe(1);
    expect(confuse(trooper(), 9).applied).toBeFalsy();
    expect(confuse(trooper(), 0).applied).toBeFalsy();
  });

  it('restored from a save it still goes back to the first faction', () => {
    const target = trooper({ faction: { id: 2 }, factionId: 2 });
    const effect = confuse(target, 2, 200, 1);
    expect(target.clearAllActions).not.toHaveBeenCalled();
    effect.onRemove();
    expect(target.factionId).toBe(1);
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
