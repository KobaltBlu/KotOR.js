/**
 * An item that is taken off can join a stack of its kind in the bag. Putting
 * it on again must take it from there, or there is one more of it than before.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleCreatureArmorSlot as Slot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { GFFObject } from '@core/resource/GFFObject';
import { ActionSwitchWeapons } from '@engine/actions/ActionSwitchWeapons';
import { MenuEquipment } from '@engine/games/kotor/menu/MenuEquipment';
import { MenuEquipment as TSLMenuEquipment } from '@engine/games/tsl/menu/MenuEquipment';
import { InventoryManager } from '@engine/managers/InventoryManager';
import { Creature } from '@engine/module/creature/Creature';
import { Item } from '@engine/module/Item';
import { GameState } from '@engine/runtime/GameState';

const weapon = (tag: string, stackSize = 1): Item => {
  const item = new Item(new GFFObject());
  return Object.assign(item, {
    loaded: true, tag, baseItemId: 20, baseItem: { stacking: 99, weaponSize: 2, equipableSlots: 0x30 }, stackSize,
    charges: 0, modelVariation: 1, plot: false, stolen: 0, infinite: 0,
    applyEquippedEffects: jest.fn(),
  } as any);
};

let worn: Record<number, Item | undefined>;
let hero: any;

/** How many of a kind there are, worn or in the bag. */
const count = (tag: string) => [...Object.values(worn), ...InventoryManager.inventory]
  .filter((item) => item?.tag === tag)
  .reduce((sum, item) => sum + item!.getStackSize(), 0);

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => {});
  worn = {};
  hero = Object.assign(Object.create(Creature.prototype), {
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    combatData: {}, combatRound: { clearActions: jest.fn() }, actionQueue: [],
    removeEffectsByCreator: jest.fn(), clearAllActions: jest.fn(),
    isDead: () => false, isDebilitated: () => false,
    GetItemInSlot: (slot: number) => worn[slot],
    unequipSlot: (slot: number) => {
      const item = worn[slot];
      worn[slot] = undefined;
      item?.onUnEquip(hero);
    },
    equipItem: async (slot: number, item: Item) => {
      hero.unequipSlot(slot);
      worn[slot] = item.onEquip(hero, slot);
    },
  });
  InventoryManager.inventory = [];
  Object.assign(GameState as any, {
    Module: { Area: { Item } }, InventoryManager,
    TwoDAManager: { datatables: new Map() },
    SWRuleSet: { itemPropsDef: [], costTables: [], weaponSounds: [] },
    UINotificationManager: { EnableUINotificationIconType: () => {} },
    PartyManager: { Player: {}, party: [hero], getCurrentPlayer: () => hero },
  });
});

const chooser = () => Object.assign(new MenuEquipment() as any, {
  equipmentSelectionActive: true, slot: Slot.RIGHTHAND, previouslyEquipped: worn[Slot.RIGHTHAND],
  getActiveCreature: () => hero, showCantEquipMessage: jest.fn(), updateInventoryDisplay: jest.fn(), playGuiSound: jest.fn(),
});

describe('trying on another weapon', () => {
  it('and backing out leaves as many as there were', async () => {
    worn[Slot.RIGHTHAND] = weapon('blaster');
    const sword = weapon('sword');
    InventoryManager.inventory = [weapon('blaster', 2), sword];
    const menu = chooser();
    await menu.previewEquipSelection(sword);
    expect([worn[Slot.RIGHTHAND]!.tag, count('blaster'), count('sword')]).toEqual(['sword', 3, 1]);
    await menu.revertPreview();
    expect([worn[Slot.RIGHTHAND]!.tag, count('blaster'), count('sword')]).toEqual(['blaster', 3, 1]);
  });
});

describe('switching weapon sets', () => {
  const pair = () => {
    worn = { [Slot.RIGHTHAND]: weapon('blaster'), [Slot.LEFTHAND]: weapon('blaster'), [Slot.RIGHTHAND2]: weapon('sword') };
    InventoryManager.inventory = [weapon('blaster'), weapon('sword')];
  };
  const tags = () => [Slot.RIGHTHAND, Slot.LEFTHAND, Slot.RIGHTHAND2, Slot.LEFTHAND2].map((slot) => worn[slot]?.tag);

  it.each([
    ['on the equipment screen', async () => {
      const menu = Object.assign(new TSLMenuEquipment() as any, { getActiveCreature: () => hero, updateInventoryDisplay: jest.fn(), BTN_SWAPWEAPONS: {} });
      await menu.swapWeaponConfigs();
    }],
    ['during play', async () => {
      const action = new ActionSwitchWeapons();
      action.owner = hero;
      action.update(0);
    }],
  ])('%s makes no extra weapons and keeps two of a kind in hand', async (_where, press) => {
    pair();
    await press();
    expect(tags()).toEqual(['sword', undefined, 'blaster', 'blaster']);
    expect([count('blaster'), count('sword')]).toEqual([3, 2]);
    await press();
    expect(tags()).toEqual(['blaster', 'blaster', 'sword', undefined]);
    expect([count('blaster'), count('sword')]).toEqual([3, 2]);
  });
});
