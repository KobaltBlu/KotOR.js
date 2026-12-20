/**
 * Planting a mine uses one from the planter's inventory; the last of a stack
 * leaves the inventory, and a mine no longer held can't be planted again.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { holdsMineItem, takePlantedMine, type MineInventory } from '@engine/actions/mine-item';

class Mine {
  constructor(public stack: number){}
  getStackSize(){ return this.stack; }
  setStackSize(size: number){ this.stack = size; }
}

function inventory(...items: Mine[]): MineInventory<Mine> & { items: Mine[] } {
  const list = [...items];
  return { items: list, remove: (item) => { list.splice(list.indexOf(item), 1); } };
}

describe('takePlantedMine', () => {
  it('takes one from a stack', () => {
    const mine = new Mine(3);
    const inv = inventory(mine);
    expect(takePlantedMine(inv, mine)).toBe(true);
    expect(mine.stack).toBe(2);
    expect(inv.items).toContain(mine);
  });

  it('removes the last mine of a stack', () => {
    const mine = new Mine(1);
    const inv = inventory(mine);
    expect(takePlantedMine(inv, mine)).toBe(true);
    expect(inv.items).not.toContain(mine);
  });

  it('a used-up mine is no longer held, so a second plant of it is refused', () => {
    const mine = new Mine(1);
    const inv = inventory(mine);
    takePlantedMine(inv, mine);
    expect(holdsMineItem(inv, mine)).toBe(false);
    expect(takePlantedMine(inv, mine)).toBe(false);
  });
});
