/**
 * What items are worth. The template's Cost field and the base item's
 * itemmultiplier play no part.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import '@engine/runtime/GameState';
import { Item } from '@engine/module/Item';

function price(fields: Record<string, any>): number {
  const item = Object.assign(Object.create(Item.prototype), { cost: 0, addCost: 0, plot: false, ...fields });
  return item.getGoldPieceValue();
}

describe('Item.getGoldPieceValue', () => {
  it('is the AddCost', () => {
    expect(price({ cost: 900, addCost: 900, baseItem: { itemMultiplier: 2, costMultiplier: 1 } })).toBe(900);
    expect(price({ cost: 0, addCost: 10000, baseItem: { itemMultiplier: 1, costMultiplier: 1 } })).toBe(10000);
  });
  it('follows a changed cost multiplier, cutting off the fraction', () => {
    expect(price({ addCost: 25, baseItem: { costMultiplier: 0.5 } })).toBe(12);
  });
  it('is at least 1, and nothing for a plot item', () => {
    expect(price({ cost: 500, baseItem: { costMultiplier: 1 } })).toBe(1);
    expect(price({ addCost: 500, plot: true, baseItem: { costMultiplier: 1 } })).toBe(0);
  });
});
