import { beforeEach, describe, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { isStandInLeading, lockUp } from '@engine/multiplayer/hero/captivity';
import { GameState } from '@engine/runtime/GameState';

let isRescued = false;

function heroWith(worn: Record<number, any>, bag: any[]): any {
  const live = {
    id: 7,
    GetItemInSlot: (slot: number) => worn[slot],
    unequipSlot(slot: number){ GameState.InventoryManager.inventory.push(worn[slot]); delete worn[slot]; },
    loadModel: async () => {},
  };
  return { bag, live, lockers: [] };
}

beforeEach(() => {
  isRescued = false;
  (GameState as any).GameKey = GameEngineType.KOTOR;
  (GameState as any).module = { filename: 'LEV_M40AA' };
  (GameState as any).InventoryManager = { inventory: [] };
  (GameState as any).GlobalVariableManager = { GetGlobalBoolean: (name: string) => name === 'LEV_RESCUE' && isRescued };
  (GameState as any).PartyManager = { SwitchedPlayerNPC: -1, party: [] };
});

const robe = { tag: 'robe' };
const medpac = { tag: 'medpac' };
const key = { tag: 'key', plot: 1, getTag: () => 'key' };

describe('a captured hero', () => {
  it('loses all they wear and carry to a locker', () => {
    const worn = { [ModuleCreatureArmorSlot.ARMOR]: robe };
    const hero = heroWith(worn, [medpac]);
    lockUp(hero);
    expect([worn, hero.bag]).toEqual([{}, []]);
    expect(hero.lockers).toMatchObject([{ area: 'lev_m40aa', tag: 'lev40_ptylocker' }]);
    expect(new Set(hero.lockers[0].things)).toEqual(new Set([robe, medpac]));
    expect(GameState.InventoryManager.inventory).toEqual([]);
  });

  it('keeps story items with everyone\'s', () => {
    GameState.InventoryManager.inventory.push(key as any);
    const hero = heroWith({}, [medpac]);
    lockUp(hero);
    expect(hero.lockers[0].things).toEqual([medpac]);
    expect(GameState.InventoryManager.inventory).toEqual([key]);
  });

  it('is not robbed twice', () => {
    const hero = heroWith({}, [robe]);
    lockUp(hero);
    hero.bag.push(hero.lockers[0].things.pop());
    lockUp(hero);
    expect(hero.bag).toEqual([robe]);
  });

  it.each([['after the rescue', 'lev_m40aa', true], ['elsewhere', 'lev_m40ab', false]])('is left alone %s', (_when, filename, rescued) => {
    (GameState as any).module.filename = filename;
    isRescued = rescued;
    const hero = heroWith({}, [robe]);
    lockUp(hero);
    expect([hero.bag, hero.lockers]).toEqual([[robe], []]);
  });
});

it('a companion leads in the player\'s place only after a script made them the player', () => {
  expect(isStandInLeading()).toBe(false);
  GameState.PartyManager.SwitchedPlayerNPC = 0;
  expect(isStandInLeading()).toBe(true);
});
