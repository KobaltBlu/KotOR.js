/**
 * Equipping from a stack splits one item off and equips that copy. Two party
 * members putting on Tusken robes from one stack of two must each wear their
 * own robe, so taking one off (or destroying it) removes only that robe's
 * disguise.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { Item } from '@engine/module/Item';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';

const G = GameState as any;
const saved = { party: G.PartyManager, inventory: G.InventoryManager };

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  G.PartyManager = saved.party;
  G.InventoryManager = saved.inventory;
  jest.restoreAllMocks();
});

function makeItem(fields: Record<string, any> = {}): Item {
  const item = Object.assign(Object.create(Item.prototype), {
    tag: 'tat17_sandperdis', stackSize: 1, effects: [], properties: [], ...fields,
  });
  item.isDisguise = () => false;
  return item;
}

function makeCreature(): any {
  return { inventory: [], removeItem: jest.fn(), addEffect: jest.fn(), removeEffectsByType: jest.fn() };
}

describe('Item.onEquip', () => {
  it('splits one item off a stack and equips the copy', () => {
    const stack = makeItem({ stackSize: 2 });
    const single = makeItem();
    stack.clone = jest.fn(() => single) as any;
    const pc = makeCreature();
    G.PartyManager = { party: [pc] };
    G.InventoryManager = { inventory: [stack], removeItem: jest.fn() };

    const equipped = stack.onEquip(pc);

    expect(equipped).toBe(single);
    expect(stack.getStackSize()).toBe(1);
    expect(G.InventoryManager.inventory).toEqual([stack]);
    expect(G.InventoryManager.removeItem).not.toHaveBeenCalled();
    expect(single.getPossessor()).toBe(pc);
  });

  it('takes the last item of a stack out of the party inventory', () => {
    const item = makeItem();
    const pc = makeCreature();
    G.PartyManager = { party: [pc] };
    G.InventoryManager = { inventory: [item], removeItem: jest.fn() };

    expect(item.onEquip(pc)).toBe(item);
    expect(G.InventoryManager.removeItem).toHaveBeenCalledWith(item);
  });

  it("takes a non-party creature's item out of its own inventory", () => {
    const item = makeItem();
    const npc = makeCreature();
    G.PartyManager = { party: [] };
    G.InventoryManager = { inventory: [], removeItem: jest.fn() };

    expect(item.onEquip(npc)).toBe(item);
    expect(npc.removeItem).toHaveBeenCalledWith(item, 1);
  });

  it('the disguise belongs to the equipped copy, not the stack', () => {
    const stack = makeItem({ stackSize: 2 });
    const single = makeItem();
    single.isDisguise = () => true;
    single.getDisguiseAppearanceId = () => 46;
    stack.clone = jest.fn(() => single) as any;
    const pc = makeCreature();
    G.PartyManager = { party: [pc] };
    G.InventoryManager = { inventory: [stack], removeItem: jest.fn() };

    stack.onEquip(pc);

    expect(pc.addEffect).toHaveBeenCalledTimes(1);
    const effect: any = pc.addEffect.mock.calls[0][0];
    expect(effect.creator).toBe(single);
    expect(effect.getInt(0)).toBe(46);
    expect(effect.getDurationType()).toBe(GameEffectDurationType.EQUIPPED);
  });
});
