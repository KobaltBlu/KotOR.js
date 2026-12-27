/**
 * Vitality and Force points lent by effects: used up first, gone with the effect.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'KOTOR', PartyManager: { SwitchedPlayerNPC: -1 }, GameEffectFactory: {} },
}));
jest.mock('@engine/gui', () => ({ LBL_3DView: class {} }));
jest.mock('@engine/module/creature/Creature', () => ({ createDefaultPartyFollowInfo: jest.fn() }));
jest.mock('@engine/runtime/ModuleLoadCoordinator', () => ({ ModuleLoadCoordinator: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: {} }));
jest.mock('@engine/odyssey', () => ({ OdysseyModel: class {} }));
jest.mock('@engine/loaders', () => ({ MDLLoader: {}, ResourceLoader: {} }));

import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EffectTemporaryForce } from '@engine/effects/EffectTemporaryForce';
import { EffectTemporaryHitPoints } from '@engine/effects/EffectTemporaryHitPoints';
import { GameEffect } from '@engine/effects/GameEffect';
import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { createTestRuntimeContext } from '@engine/runtime/context';
import { GameState } from '@engine/runtime/GameState';

const factory = (GameState as any).GameEffectFactory;

/** 20 of 30 vitality of its own, 10 of 40 Force points. */
function creature(over: any = {}): any {
  const host: any = {
    objectType: GameObjectType.Creature, effects: [] as any[], applied: [] as number[],
    hitPoints: 30, currentHitPoints: 20, temporaryHitPoints: 0,
    forcePoints: 40, currentForce: 10, temporaryForce: 0,
    isPC: false, race: 6, classes: [], levelStats: [],
    getMaxHP: () => 30, getHasFeat: () => false, getAppearance: () => ({ bloodcolr: 'G' }),
    isDead(){ return this.getHP() <= 0; },
    addEffect(effect: GameEffect){ this.applied.push(effect.type === GameEffectType.EffectVisualEffect ? effect.getInt(0) : effect.type); },
    removeEffect(effect: GameEffect){ this.effects.splice(this.effects.indexOf(effect), 1); effect.onRemove(); },
    ...over,
  };
  const stats = new CreatureStatsService(host, createTestRuntimeContext());
  jest.spyOn(stats, 'getMaxFP').mockReturnValue(40);
  for(const name of ['getHP', 'getOwnHP', 'setHP', 'addHP', 'subtractHP', 'getFP', 'subtractFP'] as const){
    host[name] = (...args: any[]) => (stats as any)[name](...args);
  }
  return host;
}

function lend(who: any, effect: GameEffect, amount: number): GameEffect {
  effect.setInt(0, amount);
  effect.setAttachedObject(who);
  effect.onApply();
  who.effects.push(effect);
  return effect;
}

beforeEach(() => {
  for(const [name, type] of [['EffectDeath', GameEffectType.EffectDeath], ['EffectVisualEffect', GameEffectType.EffectVisualEffect]] as const){
    factory[name] = class extends GameEffect { constructor(){ super(); this.type = type; } };
  }
});

describe('temporary vitality', () => {
  it('comes on top and goes with the effect', () => {
    const who = creature();
    const stim = lend(who, new EffectTemporaryHitPoints(), 12);
    expect([who.getHP(), who.getOwnHP()]).toEqual([32, 20]);
    who.removeEffect(stim);
    expect([who.getHP(), who.applied]).toEqual([20, []]);
  });

  it('is used up first, and a used up effect ends', () => {
    const who = creature();
    const first = lend(who, new EffectTemporaryHitPoints(), 5);
    const second = lend(who, new EffectTemporaryHitPoints(), 10);
    who.subtractHP(8);
    expect([who.effects, second.getInt(0), who.getHP(), who.getOwnHP()]).toEqual([[second], 7, 27, 20]);
    expect(who.effects).not.toContain(first);
    who.subtractHP(10);
    expect([who.effects, who.getHP(), who.getOwnHP()]).toEqual([[], 17, 17]);
  });

  it('is not healed back, and healing goes to the own vitality', () => {
    const who = creature();
    lend(who, new EffectTemporaryHitPoints(), 12);
    who.addHP(50);
    expect([who.getOwnHP(), who.getHP()]).toEqual([30, 42]);
  });

  it('kills whoever it alone kept alive', () => {
    const who = creature();
    const stim = lend(who, new EffectTemporaryHitPoints(), 12);
    who.setHP(-3);
    expect(who.isDead()).toBe(false);
    who.removeEffect(stim);
    expect(who.applied).toEqual([0x9f, GameEffectType.EffectDeath]);
  });
});

describe('temporary Force points', () => {
  it('are spent first and go with the effect', () => {
    const who = creature();
    const effect = lend(who, new EffectTemporaryForce(), 20);
    expect(who.getFP()).toBe(30);
    who.removeEffect(effect);
    expect(who.getFP()).toBe(10);
  });

  it('leave a debt when they were already spent', () => {
    const who = creature({ currentForce: 30 });
    const effect = lend(who, new EffectTemporaryForce(), 20);
    who.subtractFP(15);
    who.removeEffect(effect);
    expect([who.getFP(), who.temporaryForce]).toEqual([15, -15]);
    who.subtractFP(5);
    expect([who.getFP(), who.temporaryForce]).toEqual([10, 0]);
  });
});
