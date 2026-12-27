/**
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { updateColdBreath } from '@engine/module/creature/coldBreath';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';

class Visual {
  type = GameEffectType.EffectVisualEffect;
  ints: number[] = [];
  setCreator(){}
  setDurationType(){}
  setInt(i: number, value: number){ this.ints[i] = value; }
  getInt(i: number){ return this.ints[i] ?? 0; }
}

function makeCreature(race = 6): any {
  const creature: any = { effects: [], getRace: () => race };
  creature.addEffect = (effect: any) => creature.effects.push(effect);
  creature.removeEffect = (effect: any) => creature.effects.splice(creature.effects.indexOf(effect), 1);
  return creature;
}

const enter = (creature: any, filename: string) => {
  (GameState as any).module = { filename };
  updateColdBreath(creature);
  return creature.effects.length;
};

describe('breath in the cold', () => {
  beforeEach(() => {
    Object.assign(GameState as any, {
      GameKey: GameEngineType.TSL, GameEffectFactory: { EffectVisualEffect: Visual },
    });
  });

  it('shows on the Telos plateau, once, and goes away elsewhere', () => {
    const creature = makeCreature();
    expect(enter(creature, '262TEL')).toBe(0);
    expect(enter(creature, '261TEL')).toBe(1);
    expect(creature.effects[0].getInt(0)).toBe(7003);
    expect(enter(creature, '261tel')).toBe(1);
    expect(enter(creature, '262TEL')).toBe(0);
  });

  it('is not for droids, nor for K1', () => {
    expect(enter(makeCreature(5), '261TEL')).toBe(0);
    (GameState as any).GameKey = GameEngineType.KOTOR;
    expect(enter(makeCreature(), '261TEL')).toBe(0);
  });
});
