/**
 * @jest-environment node
 *
 * The type of damage an item does when its base item names none (gloves).
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import '@engine/items/ItemProperty';
import { Item } from '@engine/module/Item';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';

const damageFlags = (flags: number): number => {
  const item = Object.create(Item.prototype) as Item;
  Object.assign(item, { baseItem: { damageFlags: flags } });
  return item.getDamageFlags();
};

describe('damage type of an item', () => {
  const key = GameState.GameKey;
  afterEach(() => { GameState.GameKey = key; });

  it('is universal in K1 and bludgeoning in TSL when it has none of its own', () => {
    GameState.GameKey = GameEngineType.KOTOR;
    expect(damageFlags(0)).toBe(8);
    expect(damageFlags(4)).toBe(4);
    GameState.GameKey = GameEngineType.TSL;
    expect(damageFlags(0)).toBe(1);
    expect(damageFlags(4)).toBe(4);
  });
});
