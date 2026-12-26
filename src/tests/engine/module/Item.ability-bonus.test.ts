/**
 * An item with several bonuses to one attribute gives only the highest.
 * Bonuses from different items still add up.
 * @jest-environment node
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { ItemProperty } from '@engine/items/ItemProperty';
import { Item } from '@engine/module/Item';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { createTestRuntimeContext } from '@engine/runtime/context';

const CON = 2;
const WIS = 4;

type Bonus = { ability: number; value: number; upgradeType?: number; penalty?: boolean };

function makeItem(bonuses: Bonus[], upgrades = 0): Item {
  const item = Object.create(Item.prototype) as Item;
  item.upgrades = upgrades;
  item.properties = bonuses.map(({ ability, value, upgradeType = 255, penalty }) => {
    const property = Object.create(ItemProperty.prototype) as ItemProperty;
    Object.assign(property, { item, propertyName: penalty ? ModuleItemProperty.DecreaseAbilityScore : ModuleItemProperty.Ability, subType: ability, upgradeType, useable: 1 });
    property.getValue = () => value;
    return property;
  });
  return item;
}

describe('attribute bonuses on one item', () => {
  it('counts the highest, whatever the order', () => {
    expect(makeItem([{ ability: CON, value: 1 }, { ability: CON, value: 3 }]).getCONBonus()).toBe(3);
    expect(makeItem([{ ability: CON, value: 3 }, { ability: CON, value: 1 }]).getCONBonus()).toBe(3);
  });

  it('keeps attributes apart', () => {
    const item = makeItem([{ ability: CON, value: 1 }, { ability: WIS, value: 5 }]);
    expect([item.getSTRBonus(), item.getDEXBonus(), item.getCONBonus(), item.getINTBonus(), item.getWISBonus(), item.getCHABonus()])
      .toEqual([0, 0, 1, 0, 5, 0]);
  });

  it('ignores a higher bonus until its upgrade is fitted', () => {
    const bonuses = [{ ability: CON, value: 1 }, { ability: CON, value: 3, upgradeType: 4 }];
    expect(makeItem(bonuses).getCONBonus()).toBe(1);
    expect(makeItem(bonuses, 1 << 4).getCONBonus()).toBe(3);
  });

  it('adds up across different items', () => {
    const host: any = {
      con: 14,
      effects: [],
      equipment: {
        ARMOR: makeItem([{ ability: CON, value: 1 }, { ability: CON, value: 3 }]),
        BELT: makeItem([{ ability: CON, value: 2 }]),
      },
    };
    expect(new CreatureStatsService(host, createTestRuntimeContext()).getCON()).toBe(19);
  });
});

describe('what a creature wears', () => {
  const stats = (con: number, bonuses: Bonus[], effects: any[] = []) => {
    const host: any = { con, effects, equipment: { HEAD: makeItem(bonuses) } };
    return new CreatureStatsService(host, createTestRuntimeContext());
  };
  const spell = (type: number, amount: number): any =>
    ({ type, getInt: (i: number) => [CON, amount][i] ?? 0, getSpellId: () => -1, getCreator: (): undefined => undefined });
  afterEach(() => { GameState.GameKey = GameEngineType.KOTOR; });

  it('can lower an attribute', () => {
    expect(stats(14, [{ ability: CON, value: -4, penalty: true }]).getCON()).toBe(10);
    expect(stats(14, [{ ability: CON, value: -4, penalty: true }, { ability: CON, value: 2 }]).getCON()).toBe(12);
    expect(stats(14, [{ ability: WIS, value: -4, penalty: true }]).getCON()).toBe(14);
    expect(stats(14, [{ ability: CON, value: -4, penalty: true }]).getCON(false)).toBe(14);
  });

  it('shares the limit with other bonuses', () => {
    const worn = [{ ability: CON, value: 8 }];
    GameState.GameKey = GameEngineType.KOTOR;
    expect(stats(14, worn, [spell(GameEffectType.EffectAbilityIncrease, 16)]).getCON()).toBe(34);
    GameState.GameKey = GameEngineType.TSL;
    expect(stats(14, worn, [spell(GameEffectType.EffectAbilityIncrease, 16)]).getCON()).toBe(38);
  });

  it('never takes an attribute below 3', () => {
    expect(stats(10, [], [spell(GameEffectType.EffectAbilityDecrease, 9)]).getCON()).toBe(3);
    expect(stats(8, [{ ability: CON, value: -6, penalty: true }]).getCON()).toBe(3);
  });
});
