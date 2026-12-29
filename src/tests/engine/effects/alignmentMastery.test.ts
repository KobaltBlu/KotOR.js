/**
 * What a character at either end of the alignment scale gains, and how it is held.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'KOTOR', SWRuleSet: { racialTypeCount: 7 }, TwoDAManager: { datatables: new Map() } },
}));
jest.mock('@engine/loaders', () => ({ TextureLoader: { Load: () => Promise.resolve(undefined) } }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EffectIcon } from '@engine/effects/EffectIcon';
import { EffectPureEvilPowers } from '@engine/effects/EffectPureEvilPowers';
import { EffectPureGoodPowers } from '@engine/effects/EffectPureGoodPowers';
import { prepareMasteryEffect } from '@engine/effects/alignmentMastery';
import { GameState } from '@engine/runtime/GameState';

const row = (priority: string, good: string, namestrref: string, iconresref = 'icon') => ({ iconresref, priority, good, namestrref });

function apply(Effect: any, classIds: number[], own = true, npcId = -1): any {
  const creature: any = {
    npcId,
    objectType: GameObjectType.GameObject,
    classes: classIds.map((id) => ({ id })), isOwnPlayerCharacter: () => own,
    effectIconList: [], added: [],
    addEffect(effect: any){ this.added.push(effect); effect.object = this; effect.onApply(); },
  };
  const effect = prepareMasteryEffect(new Effect(), creature);
  effect.setId(42);
  effect.object = creature;
  effect.onApply();
  return creature;
}
const gains = (creature: any) => creature.added.map((e: any) => [e.type, e.getInt(0), e.getInt(1)]);
const ability = (id: number) => [GameEffectType.EffectAbilityIncrease, id, 3];
const icon = (id: number) => [GameEffectType.EffectIcon, id, undefined];
const tidy = (list: any[]) => list.map(([t, a, b]) => (t === GameEffectType.EffectIcon ? [t, a, undefined] : [t, a, b]));

beforeEach(() => {
  (GameState as any).GameKey = GameEngineType.KOTOR;
  (GameState.TwoDAManager.datatables as Map<string, any>).set('effecticon', { rows: {
    1: row('20', '1', '100'), 2: row('5', '0', '101'), 3: row('20', '1', '102'),
    60: row('2', '****', '****', 'i_goodfull'), 61: row('2', '****', '****', 'i_evilfull'), 62: row('2', '****', '****', 'i_evilfull'),
  } });
});

describe('light side mastery', () => {
  it('raises an attribute by three, by class, in K1', () => {
    expect(tidy(gains(apply(EffectPureGoodPowers, [2, 3])))).toEqual([ability(0), icon(60)]);
    expect(tidy(gains(apply(EffectPureGoodPowers, [4])))).toEqual([ability(5), icon(60)]);
    expect(tidy(gains(apply(EffectPureGoodPowers, [5])))).toEqual([ability(2), icon(60)]);
  });

  it('goes to another player\'s hero, not to a companion', () => {
    expect(tidy(gains(apply(EffectPureGoodPowers, [4], false, 1000)))).toEqual([ability(5), icon(60)]);
    expect(tidy(gains(apply(EffectPureGoodPowers, [4], false, 2)))).toEqual([icon(60)]);
  });

  it('raises Wisdom for a TSL Consular and counts prestige classes too', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(tidy(gains(apply(EffectPureGoodPowers, [4, 12])))).toEqual([ability(4), ability(4), icon(60)]);
  });

  it('gives companions the icon alone', () => {
    expect(tidy(gains(apply(EffectPureGoodPowers, [5], false)))).toEqual([icon(60)]);
  });
});

describe('dark side mastery', () => {
  it('gives a Guardian 1d8 damage with each hand', () => {
    const creature = apply(EffectPureEvilPowers, [3]);
    expect(creature.added.slice(0, 2).map((e: any) => [e.type, e.getInt(0), e.getInt(1), e.getInt(2), e.getInt(5)])).toEqual([
      [GameEffectType.EffectDamageIncrease, 8, 3, 7, 1],
      [GameEffectType.EffectDamageIncrease, 8, 3, 7, 2],
    ]);
  });

  it('makes a K1 Sentinel immune to poison, and a TSL one quicker', () => {
    const sentinel = apply(EffectPureEvilPowers, [5]);
    expect(tidy(gains(sentinel))).toEqual([[GameEffectType.EffectImmunity, 2, 7], icon(61)]);
    expect(sentinel.added[0].getInt(2)).toBe(0); // against anyone, whatever their alignment
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(tidy(gains(apply(EffectPureEvilPowers, [5])))).toEqual([ability(1), icon(62)]);
  });
});

it('ties the bonuses to the mastery effect and keeps them out of saves and off the sheet', () => {
  for(const effect of apply(EffectPureGoodPowers, [3]).added){
    expect([effect.id, effect.skipOnLoad, effect.isExposed, effect.getDurationType()]).toEqual([42, true, false, 4]);
  }
});

describe('effect icons', () => {
  const show = (ids: number[]) => {
    const creature: any = { objectType: GameObjectType.GameObject, effectIconList: [] };
    const effects = ids.map((id) => {
      const effect = new EffectIcon();
      effect.setInt(0, id);
      effect.setDurationType(2);
      effect.object = creature;
      effect.onApply();
      return effect;
    });
    return { creature, effects, ids: () => creature.effectIconList.map((i: any) => i.id) };
  };

  it('come from effecticon.2da, lowest priority number first', () => {
    const shown = show([1, 2, 3, 1]);
    expect(shown.ids()).toEqual([2, 1, 3]);
    expect(shown.creature.effectIconList.map((i: any) => i.good)).toEqual([false, true, true]);
    shown.effects[1].onRemove();
    expect(shown.ids()).toEqual([1, 3]);
  });

  it('leave out rows TSL has no name for; K1 shows them', () => {
    expect(show([60]).ids()).toEqual([60]);
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(show([60, 1]).ids()).toEqual([1]);
  });
});
