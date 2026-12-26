/**
 * One energy shield at a time, healing the fallen, and who reacts to damage.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => {
  const GameState: any = { GameKey: 'KOTOR', SWRuleSet: {}, PartyManager: { party: [] }, GameEffectFactory: {} };
  return { GameState };
});
jest.mock('@engine/combat/combatLog', () => ({
  sendFeedbackTo: jest.fn(), sendFeedbackToBoth: jest.fn(), logDamage: jest.fn(), damageWord: () => '',
}));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.creature }));
jest.mock('@engine/combat/difficultySettings', () => ({ applyPartyDifficultyDamage: (_: unknown, n: number) => n }));

import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { sendFeedbackTo, sendFeedbackToBoth } from '@engine/combat/combatLog';
import { EffectDamage } from '@engine/effects/EffectDamage';
import { EffectForceShield } from '@engine/effects/EffectForceShield';
import { EffectHeal } from '@engine/effects/EffectHeal';
import { EffectHealForcePoints } from '@engine/effects/EffectHealForcePoints';
import { GameEffect } from '@engine/effects/GameEffect';
import { SWForceShield } from '@engine/rules/SWForceShield';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;

class Part extends GameEffect {
  constructor(type: GameEffectType){ super(); this.type = type; }
}

function someone(hp = 50, extra: Record<string, unknown> = {}): any {
  return {
    creature: true, objectType: GameObjectType.GameObject,
    effects: [], hp, appearance: 1, combatData: { lastDamageAmounts: [] },
    getHP(){ return this.hp; }, getOwnHP(){ return this.hp; }, getMaxHP: () => 100, addHP(n: number){ this.hp += n; }, subtractHP(n: number){ this.hp -= n; },
    fp: 10, getFP(){ return this.fp; }, getMaxFP: () => 40, addFP(n: number){ this.fp += n; },
    assignHostileActor(){}, onDamaged: jest.fn(),
    addEffect(e: any){ e.setAttachedObject(this); e.onApply(this); if(e.applied) this.effects.push(e); },
    removeEffect(e: any){ if(!this.effects.includes(e)) return; this.effects = this.effects.filter((o: any) => o !== e); e.onRemove?.(); },
    ...extra,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  state.GameKey = 'KOTOR';
  state.GameEffectFactory = {
    EffectVisualEffect: class extends Part { constructor(){ super(GameEffectType.EffectVisualEffect); } },
    EffectDamageResistance: class extends Part { constructor(){ super(GameEffectType.EffectDamageResistance); } },
  };
  state.SWRuleSet.forceShields = [20, 50].map((amount, __index) => SWForceShield.From2DA({
    __index, visualeffectdef: 2045, damageflags: 6208, vulnerflags: 2048, resistance: 300, amount, appearance_01: 60, visualeffect_01: 2032, radius_01: 1.5,
  }));
});

function shield(row: number): EffectForceShield {
  const effect = new EffectForceShield();
  effect.setInt(0, row);
  effect.initialize();
  return effect;
}
const ofType = (who: any, type: GameEffectType) => who.effects.filter((e: any) => e.type === type);

describe('energy shields', () => {
  it('replaces the shield already worn, with its look and its pool', () => {
    const who = someone();
    who.addEffect(shield(0));
    who.addEffect(shield(1));
    expect(ofType(who, GameEffectType.EffectForceShield)).toHaveLength(1);
    expect(ofType(who, GameEffectType.EffectVisualEffect)).toHaveLength(1);
    const pools = ofType(who, GameEffectType.EffectDamageResistance);
    expect(pools.map((e: any) => e.getInt(2))).toEqual([50]);
    expect(pools[0].getInt(3)).toBe(2048);
  });

  it('fits the shell to the body', () => {
    const droid = someone(50, { appearance: 60 });
    droid.addEffect(shield(0));
    expect(ofType(droid, GameEffectType.EffectVisualEffect)[0].getInt(0)).toBe(2032);
    const human = someone();
    human.addEffect(shield(0));
    expect(ofType(human, GameEffectType.EffectVisualEffect)[0].getInt(0)).toBe(2045);
  });

  it('gives way to power attacks in TSL only', () => {
    const k1 = someone();
    k1.addEffect(shield(0));
    expect(ofType(k1, GameEffectType.EffectDamageResistance)[0].getInt(4) || 0).toBe(0);
    state.GameKey = 'TSL';
    const tsl = someone();
    tsl.addEffect(shield(0));
    expect(ofType(tsl, GameEffectType.EffectDamageResistance)[0].getInt(4)).toBe(1);
  });
});

describe('healing', () => {
  const heal = (who: any, amount: number, quiet = 0) => {
    const effect = new EffectHeal();
    effect.setInt(0, amount);
    effect.setInt(2, quiet);
    who.addEffect(effect);
  };

  it('does nothing for the fallen', () => {
    const who = someone(-3);
    heal(who, 40);
    expect(who.hp).toBe(-3);
    expect(sendFeedbackToBoth).not.toHaveBeenCalled();
  });

  it('logs the points that were really regained', () => {
    const who = someone(90);
    heal(who, 40);
    expect(who.hp).toBe(100);
    expect(sendFeedbackToBoth).toHaveBeenCalledWith(who, undefined, 0x97, [who, 10]);
  });

  it('stays quiet when asked to', () => {
    const who = someone(50);
    heal(who, 5, 1);
    expect(who.hp).toBe(55);
    expect(sendFeedbackToBoth).not.toHaveBeenCalled();
  });

  it('logs restored Force points in TSL, and regenerated ones in both games', () => {
    const restore = (regenerated: number) => {
      const effect = new EffectHealForcePoints();
      effect.setInt(0, 5);
      effect.setInt(1, regenerated);
      someone().addEffect(effect);
    };
    restore(0);
    expect(sendFeedbackTo).not.toHaveBeenCalled();
    restore(54);
    expect(sendFeedbackTo).toHaveBeenCalledTimes(1);
    state.GameKey = 'TSL';
    restore(0);
    expect(sendFeedbackTo).toHaveBeenCalledTimes(2);
  });
});

describe('reacting to damage', () => {
  /** Script damage unless it comes ready from a weapon hit. */
  const strike = (who: any, amount: number, flags: number, { weapon = 0, power = 0 } = {}) => {
    const effect = new EffectDamage();
    effect.setInt(14, amount);
    effect.setInt(17, flags);
    effect.setInt(18, power);
    effect.setInt(19, weapon);
    who.addEffect(effect);
  };
  const warded = (type: GameEffectType, ...ints: number[]) => {
    const who = someone();
    const ward = new Part(type);
    ints.forEach((value, i) => ward.setInt(i, value));
    who.effects.push(ward);
    return who;
  };

  it('counts script damage that was stopped completely', () => {
    const who = warded(GameEffectType.EffectDamageResistance, 8, 50, 0);
    strike(who, 10, 8);
    expect(who.hp).toBe(50);
    expect(who.onDamaged).toHaveBeenCalledWith(false);
  });

  it('counts any blow against someone who cannot be hurt', () => {
    const who = someone(50, { plot: true });
    strike(who, 10, 8);
    expect(who.hp).toBe(50);
    expect(who.onDamaged).toHaveBeenCalledWith(false);
  });

  it('leaves out a weapon hit that came to nothing', () => {
    const who = someone();
    strike(who, 0, 1, { weapon: 1 });
    expect(who.onDamaged).not.toHaveBeenCalled();
  });

  it('reduces only physical script damage, whatever power it asked for', () => {
    const fire = warded(GameEffectType.EffectDamageReduction, 5, 1, 0);
    strike(fire, 10, 256);
    expect(fire.hp).toBe(40);
    const blunt = warded(GameEffectType.EffectDamageReduction, 5, 1, 0);
    strike(blunt, 10, 1, { power: 6 });
    expect(blunt.hp).toBe(45);
  });
});
