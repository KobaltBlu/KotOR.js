/**
 * Trying an item on puts it on for real. Every way out of the item list, also
 * while models are still loading, leaves as many items as there were: Back puts
 * the old one on again, and going to another screen keeps the one being tried.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleCreatureArmorSlot as Slot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { GFFObject } from '@core/resource/GFFObject';
import { MenuEquipment } from '@engine/games/kotor/menu/MenuEquipment';
import { MenuEquipment as TSLMenuEquipment } from '@engine/games/tsl/menu/MenuEquipment';
import { GameMenu } from '@engine/gui';
import { InventoryManager } from '@engine/managers/InventoryManager';
import { Creature } from '@engine/module/creature/Creature';
import { CreatureEquipmentService } from '@engine/module/creature/CreatureEquipmentService';
import { Item } from '@engine/module/Item';
import { createTestRuntimeContext } from '@engine/runtime/context';
import { GameState } from '@engine/runtime/GameState';

/** Model loads that are still under way. */
let loading: (() => void)[];
const settle = async () => {
  for(let i = 0; i < 10; i++){
    loading.splice(0).forEach((done) => done());
    await new Promise((resolve) => setImmediate(resolve));
  }
};

const make = (tag: string, weaponSize = 2): Item => Object.assign(new Item(new GFFObject()), {
  loaded: true, tag, baseItemId: 20, baseItem: { stacking: 99, weaponSize, equipableSlots: 0x3ffff }, stackSize: 1,
  charges: 0, modelVariation: 1, plot: false, stolen: 0, infinite: 0,
  applyEquippedEffects: jest.fn(), loadModel: () => new Promise<void>((done) => loading.push(done)),
} as any);

const person = (equipment: Record<string, Item>): any => {
  const host: any = Object.assign(Object.create(Creature.prototype), {
    objectType: GameObjectType.GameObject | GameObjectType.Creature, equipment,
    combatData: {}, combatRound: { clearActions: jest.fn() }, actionQueue: [],
    removeEffectsByCreator: jest.fn(), clearAllActions: jest.fn(), loadModel: async () => {},
  });
  host.equipmentService = new CreatureEquipmentService(host, createTestRuntimeContext());
  return host;
};

let hero: any;
let friend: any;
const bag = () => InventoryManager.inventory.map((item) => item.tag).sort();
const worn = (who: any) => Object.fromEntries(Object.entries(who.equipment).filter(([, item]) => item).map(([slot, item]: any) => [slot, item.tag]));

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => {});
  loading = [];
  hero = person({});
  friend = person({});
  InventoryManager.inventory = [];
  Object.assign(GameState as any, {
    Module: { Area: { Item } }, InventoryManager, module: undefined,
    TwoDAManager: { datatables: new Map() },
    SWRuleSet: { itemPropsDef: [], costTables: [], weaponSounds: [] },
    UINotificationManager: { EnableUINotificationIconType: () => {} },
    PartyManager: { Player: hero, party: [hero, friend], getCurrentPlayer: () => hero },
  });
});

describe.each([['KotOR', MenuEquipment], ['TSL', TSLMenuEquipment]])('%s: trying an item on', (_game, Menu: any) => {
  const choose = (slot: number) => {
    const menu = new Menu();
    for(const name of ['updateList', 'updateInventoryDisplay', 'updateListHover', 'updateSelected', 'showCantEquipMessage', 'playGuiSound', 'refreshCharacterPanel']) menu[name] = jest.fn();
    menu.getActiveCreature = () => (GameState as any).PartyManager.party[0];
    return Object.assign(menu, {
      slot, activeSlot: slot, equipmentSelectionActive: true, choosingFor: hero, previouslyEquipped: hero.GetItemInSlot(slot),
    });
  };

  it('loses nothing when the next one is picked before the first has loaded', async () => {
    hero.equipment.ARMOR = make('robe');
    const [mail, plate] = [make('mail'), make('plate')];
    InventoryManager.inventory = [mail, plate];
    const menu = choose(Slot.ARMOR);
    void menu.previewEquipSelection(mail);
    void menu.previewEquipSelection(plate);
    await settle();
    expect([worn(hero), bag()]).toEqual([{ ARMOR: 'plate' }, ['mail', 'robe']]);
  });

  it.each([1, 2])('puts the old one back on Back, pressed %i times while it loads', async (presses) => {
    hero.equipment.ARMOR = make('robe');
    const mail = make('mail');
    InventoryManager.inventory = [mail, make('robe')];
    const menu = choose(Slot.ARMOR);
    void menu.previewEquipSelection(mail);
    for(let i = 0; i < presses; i++) void menu.cancelEquipmentSelection();
    await settle();
    expect([worn(hero), bag()]).toEqual([{ ARMOR: 'robe' }, ['mail', 'robe']]);
    expect(menu.equipmentSelectionActive).toBe(false);
  });

  it('gives both hands back their weapons, even when the screen is left at once', async () => {
    Object.assign(hero.equipment, { RIGHTHAND: make('sword'), LEFTHAND: make('dagger') });
    const rifle = make('rifle', 4);
    InventoryManager.inventory = [rifle];
    const menu = choose(Slot.RIGHTHAND);
    void menu.previewEquipSelection(rifle);
    expect(worn(hero)).toEqual({ RIGHTHAND: 'rifle' });
    void menu.cancelEquipmentSelection();
    expect([worn(hero), InventoryManager.inventory.length]).toEqual([{ RIGHTHAND: 'sword', LEFTHAND: 'dagger' }, 1]);
    await settle();
    expect(worn(hero)).toEqual({ RIGHTHAND: 'sword', LEFTHAND: 'dagger' });
  });

  // Taken off, the pair becomes one stack, and what is put on again is split off it.
  it.each([1, 2])('makes no third of a pair when the old one is picked again %i times', async (picks) => {
    Object.assign(hero.equipment, { RIGHTHAND: make('sword'), LEFTHAND: make('sword') });
    const rifle = make('rifle', 4);
    InventoryManager.inventory = [rifle];
    const menu = choose(Slot.RIGHTHAND);
    const old = hero.equipment.RIGHTHAND;
    void menu.previewEquipSelection(rifle);
    for(let i = 0; i < picks; i++) void menu.previewEquipSelection(old);
    expect([worn(hero), bag()]).toEqual([{ RIGHTHAND: 'sword', LEFTHAND: 'sword' }, ['rifle']]);
    void menu.cancelEquipmentSelection();
    await settle();
    expect([worn(hero), bag()]).toEqual([{ RIGHTHAND: 'sword', LEFTHAND: 'sword' }, ['rifle']]);
  });

  it('is kept when another screen is opened', async () => {
    jest.spyOn(GameMenu.prototype, 'hide').mockImplementation(() => {});
    hero.equipment.ARMOR = make('robe');
    const mail = make('mail');
    InventoryManager.inventory = [mail];
    const menu = choose(Slot.ARMOR);
    void menu.previewEquipSelection(mail);
    menu.hide();
    await settle();
    expect([worn(hero), bag()]).toEqual([{ ARMOR: 'mail' }, ['robe']]);
  });

  it('goes back on the one it was for when the leader changes', async () => {
    hero.equipment.ARMOR = make('robe');
    friend.equipment.ARMOR = make('vest');
    const mail = make('mail');
    InventoryManager.inventory = [mail];
    const menu = choose(Slot.ARMOR);
    await Promise.all([menu.previewEquipSelection(mail), settle()]);
    (GameState as any).PartyManager.party = [friend, hero];
    menu.updateCharacterStats();
    await settle();
    expect([worn(hero), worn(friend), bag()]).toEqual([{ ARMOR: 'robe' }, { ARMOR: 'vest' }, ['mail']]);
  });
});
