/**
 * An item with several bonuses to one attribute gives only the highest.
 * Bonuses from different items still add up.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { ItemProperty } from '@engine/items/ItemProperty';
import { Item } from '@engine/module/Item';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { createTestRuntimeContext } from '@engine/runtime/context';

const CON = 2;
const WIS = 4;

type Bonus = { ability: number; value: number; upgradeType?: number };

function makeItem(bonuses: Bonus[], upgrades = 0): Item {
  const item = Object.create(Item.prototype) as Item;
  item.upgrades = upgrades;
  item.properties = bonuses.map(({ ability, value, upgradeType = 255 }) => {
    const property = Object.create(ItemProperty.prototype) as ItemProperty;
    Object.assign(property, { item, propertyName: ModuleItemProperty.Ability, subType: ability, upgradeType, useable: 1 });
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
