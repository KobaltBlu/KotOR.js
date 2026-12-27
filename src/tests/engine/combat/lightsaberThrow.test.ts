/**
 * Lightsaber Throw: how long the trip takes and what it does to each target.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));

import "@engine/module";
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { DamageType } from '@core/enums/combat/DamageType';
import { Dice } from '@core/utility/Dice';
import { planLightsaberThrow, ThrownLightsaber } from '@engine/combat/ThrownLightsaber';
import { EffectLightsaberThrow } from '@engine/effects/EffectLightsaberThrow';
import { GameState } from '@engine/runtime/GameState';
import { Vector3 } from '@math';

const at = (x: number, y: number, extra: any = {}): any => ({
  id: 100 + x * 10 + y,
  objectType: GameObjectType.GameObject | GameObjectType.Creature,
  position: new Vector3(x, y, 0),
  rotation: { z: 0 },
  effects: [],
  ...extra,
});

describe('the trip', () => {
  it('takes the same time however far the target is', () => {
    for(const distance of [3, 10, 25]){
      const thrower = at(0, 0);
      const target = at(0, distance);
      const legs = planLightsaberThrow(thrower, [target], 1940);
      expect(legs.map((leg) => leg.durationMs)).toEqual([970, 970]);
      expect(legs.map((leg) => leg.startMs)).toEqual([0, 970]);
      expect(legs[1].to).toBe(thrower);
    }
  });

  it('is shared out by length over several targets', () => {
    const legs = planLightsaberThrow(at(0, 0), [at(0, 4), at(3, 4)], 1200);
    expect(legs.map((leg) => leg.durationMs)).toEqual([400, 300, 500]);
    expect(legs.map((leg) => leg.startMs)).toEqual([0, 400, 700]);
  });

  it('follows whoever it flies to, and ends when it is back', () => {
    const thrower = at(0, 0);
    const target = at(0, 10);
    const thrown = new ThrownLightsaber(thrower, planLightsaberThrow(thrower, [target], 2000));
    thrower.thrownLightsaber = thrown;
    thrown.update(0.5);
    expect(thrown.getPosition().y).toBeCloseTo(5);
    target.position.x = 4;
    expect(thrown.getPosition().x).toBeCloseTo(2);
    thrown.update(1);
    expect(thrown.getPosition().y).toBeCloseTo(5);
    thrown.update(0.6);
    expect(thrown.completed).toBe(true);
    expect(thrower.thrownLightsaber).toBeUndefined();
  });
});

describe('the damage', () => {
  const events: any[] = [];
  const saved: Record<string, any> = {};

  beforeEach(() => {
    events.length = 0;
    for(const key of ['module', 'SWRuleSet', 'GameEffectFactory', 'GameEventFactory']) saved[key] = (GameState as any)[key];
    (GameState as any).module = {
      timeManager: { getFutureTimeFromSeconds: (s: number) => ({ pauseDay: 0, pauseTime: Math.round(s * 1000) }) },
      addEvent: (event: any) => events.push(event),
    };
    (GameState as any).SWRuleSet = { spells: { 49: { casttime: 1940 } } };
    class Effect {
      ints: number[] = [];
      setDurationType(){}
      setCreator(){}
      setObject(){}
      setInt(i: number, value: number){ this.ints[i] = value; }
    }
    (GameState as any).GameEffectFactory = {
      EffectVisualEffect: class extends Effect {},
      EffectDamage: class extends Effect {
        amount = -1; channel = -1;
        setUnmitigated(channel: number, amount: number){ this.channel = channel; this.amount = amount; }
      },
    };
    (GameState as any).GameEventFactory = {
      EventApplyEffect: class {
        effect: any; object: any; time = 0;
        setEffect(e: any){ this.effect = e; }
        setCaller(){}
        setObject(o: any){ this.object = o; }
        setDay(){}
        setTime(t: number){ this.time = t; }
      },
    };
    jest.spyOn(Dice, 'roll').mockImplementation((count = 0) => count * 6);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Object.assign(GameState as any, saved);
  });

  const throwAt = (level: number, ...targets: any[]) => {
    const thrower = at(0, 0, { equipment: { RIGHTHAND: {} }, getTotalClassLevel: () => level });
    const effect = new EffectLightsaberThrow();
    (effect as any).object = thrower;
    effect.setCreator(thrower);
    targets.forEach((target, i) => effect.setObject(i, target));
    effect.onApply();
    return events.filter((event) => 'amount' in event.effect).map((event) => ({ time: event.time, to: event.object, amount: event.effect.amount, channel: event.effect.channel }));
  };

  it('reaches each target as the lightsaber does', () => {
    const first = at(0, 4), second = at(3, 4);
    const hits = throwAt(9, first, second);
    expect(hits.map((hit) => hit.to)).toEqual([first, second]);
    expect(hits.map((hit) => hit.amount)).toEqual([24, 24]);
    expect(hits[0].channel).toBe(DamageType.ENERGY);
    expect(hits[0].time).toBe(646);
    expect(hits[1].time).toBe(646 + 485);
  });

  it('is weakened by protection from energy', () => {
    const resistance = { type: GameEffectType.EffectDamageResistance, getInt: (i: number) => [1 << DamageType.ENERGY, 10, 0][i], getSpellId: () => -1 };
    expect(throwAt(9, at(0, 4, { effects: [resistance] }))[0].amount).toBe(14);
  });

  it('is nothing for a thrower below level 2', () => {
    expect(throwAt(1, at(0, 4))).toEqual([]);
    expect(events).toHaveLength(1);
  });

  it('strikes a door or container too', () => {
    const box = at(0, 4, { objectType: GameObjectType.GameObject | GameObjectType.Placeable });
    expect(throwAt(4, box)[0].amount).toBe(12);
  });
});
