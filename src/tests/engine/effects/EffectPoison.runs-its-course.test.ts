/**
 * A poison runs its course in both games: a failed Fortitude save lets it take
 * hold, ability damage grows each period, and once its duration is up the
 * poison comes off along with everything linked to it (Plague's slow). A
 * passed save removes the poison and its links straight away.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const clock = { pauseDay: 1, pauseTime: 0 };
const talk = { active: false, dialog: {}, ended: false };
const VIRULENT = {
  dc_save: 100, duration: 72, period: 6, dam_hp: 0, dam_fp: 0,
  dam_str: 1, dam_dex: 1, dam_con: 1, dam_int: 1, dam_wis: 1, dam_chr: 1,
};

jest.mock('@engine/runtime/GameState', () => {
  // Built on first use: GameEffect itself imports GameState.
  let factory: any;
  const getFactory = () => {
    if (factory) return factory;
    const { GameEffect } = jest.requireActual('@engine/effects/GameEffect') as any;
    const { EffectAbilityDecrease } = jest.requireActual('@engine/effects/EffectAbilityDecrease') as any;
    class FakeVisual extends GameEffect { constructor(){ super(); this.type = 0x1e; } }
    class FakeResisted extends GameEffect { constructor(){ super(); this.type = 0x2c; } }
    class FakeDamage extends GameEffect { constructor(){ super(); this.type = 0x26; } }
    factory = {
      EffectVisualEffect: FakeVisual,
      EffectAbilityDecrease,
      EffectForceResisted: FakeResisted,
      EffectDamage: FakeDamage,
      EffectDamageForcePoints: FakeDamage,
    };
    return factory;
  };
  return {
    GameState: {
      GameObjectManager: { GetObjectById: (): undefined => undefined },
      CutsceneManager: talk,
      SWRuleSet: { poisons: { 2: VIRULENT } },
      module: {
        timeManager: {
          get pauseDay(){ return clock.pauseDay; },
          get pauseTime(){ return clock.pauseTime; },
          getMilisecondsElapsed: (day: number, time: number) => (clock.pauseDay - day) * 86400000 + (clock.pauseTime - time),
          getFutureTimeFromSeconds: (s: number) => ({ pauseDay: clock.pauseDay, pauseTime: clock.pauseTime + s * 1000 }),
        },
      },
      get GameEffectFactory(){ return getFactory(); },
    },
  };
});

import { GameEffect } from '@engine/effects/GameEffect';
import { EffectLink } from '@engine/effects/EffectLink';
import { EffectPoison } from '@engine/effects/EffectPoison';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameObjectEffectService } from '@engine/module/game-object/GameObjectEffectService';

let nextId = 1;

function makeCreature(saves: boolean) {
  const host: any = {
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    effects: [] as GameEffect[],
    plot: false,
    isDead: () => false,
    fortitudeSave: jest.fn(() => (saves ? 1 : 0)),
    playSoundSet: jest.fn(),
  };
  const service = new GameObjectEffectService(host, {
    getModule: () => ({}),
    nextEffectId: () => nextId++,
    isLoadingSave: () => false,
  } as any);
  host.addEffect = (e: GameEffect, t?: number, d?: number) => service.addEffect(e, t, d);
  host.removeEffect = (e: GameEffect) => service.removeEffect(e);
  host.removeEffectsById = (id: number) => service.removeEffectsById(id);
  host.getEffect = (type: number) => host.effects.find((e: GameEffect) => e.type === type);
  return host;
}

/** Plague: a virulent poison linked to a 50% slow, applied permanently. */
function applyPlague(host: any) {
  const poison = new EffectPoison();
  poison.setSpellId(38);
  poison.setInt(0, 2);
  poison.initialize();
  const slow = new GameEffect();
  slow.type = GameEffectType.EffectMovementSpeedDecrease;
  slow.setInt(0, 50);
  const link = new EffectLink(poison, slow);
  link.setDurationType(GameEffectDurationType.PERMANENT);
  host.addEffect(link, GameEffectDurationType.PERMANENT, 0);
  return { poison, slow };
}

const ofType = (host: any, type: number) => host.effects.filter((e: GameEffect) => e.type === type);
const at = (seconds: number) => { clock.pauseTime = seconds * 1000; };

describe('EffectPoison', () => {
  beforeEach(() => { talk.active = false; clock.pauseDay = 1; clock.pauseTime = 0; nextId = 1; });

  it('in TSL, shaking off a poisoning power shows as resisting it', () => {
    const { GameState } = jest.requireMock('@engine/runtime/GameState') as any;
    const { GameEngineType } = jest.requireActual('@core/enums/engine/GameEngineType') as any;
    const resisted = (game: string, spell: number) => {
      GameState.GameKey = game;
      const host = makeCreature(true);
      const given: number[] = [];
      const add = host.addEffect;
      host.addEffect = (e: GameEffect, t?: number, d?: number) => { given.push(e.type); return add(e, t, d); };
      const poison = new EffectPoison();
      poison.setSpellId(spell);
      poison.setInt(0, 2);
      host.addEffect(poison, GameEffectDurationType.PERMANENT, 0);
      return given.includes(0x2c);
    };
    try{
      expect([7, 38, 50].map((spell) => resisted(GameEngineType.TSL, spell))).toEqual([true, true, false]);
      expect(resisted(GameEngineType.KOTOR, 38)).toBe(false);
    }finally{
      delete GameState.GameKey;
    }
  });

  it('gives linked effects the link\'s id', () => {
    const host = makeCreature(false);
    const { poison, slow } = applyPlague(host);
    expect(poison.id).toBeGreaterThan(0);
    expect(slow.id).toBe(poison.id);
  });

  it('takes hold on a failed save and runs for its table duration', () => {
    const host = makeCreature(false);
    const { poison } = applyPlague(host);
    expect(host.fortitudeSave).toHaveBeenCalledWith(100, 0x0c, undefined);
    expect(poison.getDurationType()).toBe(GameEffectDurationType.TEMPORARY);
    expect(poison.getInt(5)).toBe(72);
    expect(poison.getInt(6)).toBe(6);
    const decreases = ofType(host, GameEffectType.EffectAbilityDecrease);
    expect(decreases).toHaveLength(6);
    expect(decreases.every((e: GameEffect) => e.getInt(1) === 1 && e.duration === 72)).toBe(true);
  });

  it('does nothing during a conversation and lasts that much longer', () => {
    const host = makeCreature(false);
    const { poison } = applyPlague(host);
    talk.active = true;
    at(6.5);
    poison.update(0.1);
    expect(poison.getInt(5)).toBe(78);
    talk.active = false;
    at(13);
    poison.update(0.1);
    // The second dose, not the third.
    const decreases = ofType(host, GameEffectType.EffectAbilityDecrease);
    expect(decreases.every((e: GameEffect) => e.getInt(1) === 2)).toBe(true);
    at(78);
    poison.update(0.1);
    expect(host.effects).toContain(poison);
  });

  it('deals more ability damage each period, lasting until the poison ends', () => {
    const host = makeCreature(false);
    const { poison } = applyPlague(host);
    at(6.5);
    poison.update(0.1);
    const decreases = ofType(host, GameEffectType.EffectAbilityDecrease);
    expect(decreases).toHaveLength(6);
    expect(decreases.every((e: GameEffect) => e.getInt(1) === 2 && e.duration === 66)).toBe(true);
  });

  it('comes off with its linked slow once the duration is up', () => {
    const host = makeCreature(false);
    const { poison, slow } = applyPlague(host);
    at(73);
    poison.update(0.1);
    expect(host.effects).not.toContain(poison);
    expect(host.effects).not.toContain(slow);
  });

  it('is removed with its links on a passed save', () => {
    const host = makeCreature(true);
    const { poison, slow } = applyPlague(host);
    expect(ofType(host, GameEffectType.EffectAbilityDecrease)).toHaveLength(0);
    poison.update(0.1);
    expect(host.effects).not.toContain(poison);
    expect(host.effects).not.toContain(slow);
  });

  it('does not stack on a creature that is already poisoned', () => {
    const host = makeCreature(false);
    applyPlague(host);
    const second = applyPlague(host);
    second.poison.update(0.1);
    expect(host.effects).not.toContain(second.poison);
    expect(host.effects).not.toContain(second.slow);
    expect(ofType(host, GameEffectType.EffectPoison)).toHaveLength(1);
  });
});
